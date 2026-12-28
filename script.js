// 接続先（公開してよい値。secretの鍵は絶対に書かない）
const SUPABASE_URL = "https://rvrlmehifqgyafqtsduq.supabase.co";
const SUPABASE_KEY = "sb_publishable_sUZvDJCEqzlZv1v33sBxmQ_ZFwBzXIC";

const list = document.getElementById("list");
let accessToken = null; // ログイン中の通行証

// v0.3：データベースから日付順で受け取って表示する
async function showLessons() {
  document.getElementById("add").hidden = !accessToken;
  document.getElementById("sales").hidden = true;
  list.textContent = "読み込み中…";
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/lessons?select=*&order=date`, {
      headers: { apikey: SUPABASE_KEY },
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const lessons = await res.json();
    list.textContent = lessons.length ? "" : "予定はまだありません";
    if (accessToken) showSales(lessons);

    for (const lesson of lessons) {
      const item = document.createElement("li");

      const date = document.createElement("strong");
      date.textContent = lesson.date;

      const detail = document.createElement("span");
      detail.textContent =
        `${lesson.theme}　${lesson.start}〜${lesson.end}　${lesson.fee.toLocaleString()}円`;

      // v0.2：残席は保存せず、毎回計算する
      const left = lesson.capacity - lesson.booked;
      const seats = document.createElement("div");
      if (left <= 0) {
        seats.textContent = "🈵 満席";
      } else {
        seats.textContent = `残席${left}名`;
      }

      item.append(date, detail, seats);

      // v0.5：ログイン中だけ、増減ボタンを出す
      if (accessToken) {
        const count = document.createElement("span");
        count.textContent = `申込${lesson.booked}名 `;
        item.append(count);
        for (const step of [1, -1]) {
          const button = document.createElement("button");
          const next = lesson.booked + step;
          button.textContent = step > 0 ? "＋1" : "−1";
          button.disabled = next < 0 || next > lesson.capacity;
          button.addEventListener("click", () => {
            list.querySelectorAll("button").forEach((b) => (b.disabled = true)); // 連打防止
            changeBooked(lesson, next);
          });
          item.append(button, " ");
        }
        const remove = document.createElement("button");
        remove.textContent = "削除";
        remove.addEventListener("click", () => {
          if (confirm(`${lesson.date} の予定を削除しますか？元に戻せません。`)) {
            save(`?id=eq.${lesson.id}`, "DELETE");
          }
        });
        item.append(remove);
      }
      list.append(item);
    }
  } catch (error) {
    console.error(error);
    list.textContent = "日程を読み込めませんでした";
  }
}

showLessons();

// v0.4：ログイン。受け取った通行証はメモリにだけ持つ（再読み込みでログアウト）
const form = document.getElementById("login");
const logout = document.getElementById("logout");
const message = document.getElementById("message");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  message.textContent = "確認中…";
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: document.getElementById("email").value,
        password: document.getElementById("password").value,
      }),
    });
    if (!res.ok) {
      message.textContent = "ログインできません。メールとパスワードを確認してください";
      return;
    }
    accessToken = (await res.json()).access_token;
    form.reset();
    form.hidden = true;
    logout.hidden = false;
    message.textContent = "ログイン中です";
    await showLessons();
  } catch (error) {
    console.error(error);
    message.textContent = "通信に失敗しました";
  }
});

logout.addEventListener("click", () => {
  accessToken = null;
  form.hidden = false;
  logout.hidden = true;
  message.textContent = "ログアウトしました";
  showLessons();
});

// v0.5：申込数を書き換える
async function changeBooked(lesson, next) {
  message.textContent = "保存中…";
  try {
    // booked が画面で見た値のままのときだけ更新する（2人の同時操作への備え）
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/lessons?id=eq.${lesson.id}&booked=eq.${lesson.booked}`,
      {
        method: "PATCH",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify({ booked: next }),
      }
    );
    if (res.status === 401) {
      logout.click();
      message.textContent = "時間が経ったので、もう一度ログインしてください";
      return;
    }
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const rows = await res.json();
    message.textContent = rows.length
      ? "保存しました"
      : "保存できませんでした。最新の表示を確認するか、権限を確認してください";
  } catch (error) {
    console.error(error);
    message.textContent = "保存に失敗しました";
  }
  await showLessons();
}

// v0.6：追加と削除
async function save(query, method, body) {
  message.textContent = "保存中…";
  let ok = false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/lessons${query}`, {
      method,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: body && JSON.stringify(body),
    });
    if (res.status === 401) {
      logout.click();
      message.textContent = "もう一度ログインしてください";
      return false;
    }
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    ok = (await res.json()).length > 0;
    message.textContent = ok ? "保存しました" : "保存できませんでした。権限を確認してください";
  } catch (error) {
    console.error(error);
    message.textContent = "保存に失敗しました";
  }
  await showLessons();
  return ok;
}

const add = document.getElementById("add");
add.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = add.querySelector("button");
  button.disabled = true;
  const data = Object.fromEntries(new FormData(add));
  data.capacity = Number(data.capacity);
  data.fee = Number(data.fee);
  if (await save("", "POST", data)) add.reset();
  button.disabled = false;
});

// v0.7：月ごとの売上見込み（料金 × 申込数）
function showSales(lessons) {
  const months = {};
  for (const lesson of lessons) {
    const month = lesson.date.slice(0, 7); // "2027-02-13" → "2027-02"
    months[month] ??= { people: 0, yen: 0 };
    months[month].people += lesson.booked;
    months[month].yen += lesson.fee * lesson.booked;
  }
  const sales = document.getElementById("sales");
  const title = document.createElement("h2");
  title.textContent = "月ごとの売上見込み";
  sales.replaceChildren(title);
  for (const [month, total] of Object.entries(months)) {
    const [year, m] = month.split("-");
    const row = document.createElement("p");
    row.textContent = `${year}年${Number(m)}月　申込${total.people}名　${total.yen.toLocaleString()}円`;
    sales.append(row);
  }
  sales.hidden = false;
}
