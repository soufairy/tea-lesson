// 接続先（公開してよい値。secretの鍵は絶対に書かない）
const SUPABASE_URL = "https://rvrlmehifqgyafqtsduq.supabase.co";
const SUPABASE_KEY = "sb_publishable_sUZvDJCEqzlZv1v33sBxmQ_ZFwBzXIC";

const list = document.getElementById("list");

// v0.3：データベースから日付順で受け取って表示する
async function showLessons() {
  list.textContent = "読み込み中…";
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/lessons?select=*&order=date`, {
      headers: { apikey: SUPABASE_KEY },
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const lessons = await res.json();
    list.textContent = lessons.length ? "" : "予定はまだありません";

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
      list.append(item);
    }
  } catch (error) {
    console.error(error);
    list.textContent = "日程を読み込めませんでした";
  }
}

showLessons();

// v0.4：ログイン。受け取った通行証はメモリにだけ持つ（再読み込みでログアウト）
let accessToken = null;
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
});
