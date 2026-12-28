// ===== 設定 =====
// 接続先（公開してよい値。secretの鍵は絶対に書かない）
const SUPABASE_URL = "https://rvrlmehifqgyafqtsduq.supabase.co";
const SUPABASE_KEY = "sb_publishable_sUZvDJCEqzlZv1v33sBxmQ_ZFwBzXIC";
// LINE公式アカウントのURLを入れると、各レッスンに「LINEで申し込む」ボタンが出る
const LINE_URL = "";
const PHOTO_BUCKET = "lesson-photos"; // 写真の置き場所の名前（Supabase Storage）
const SESSION_KEY = "tea-lesson-refresh-token"; // ブラウザに覚えさせるときの名前

// ===== 画面の部品 =====
const list = document.getElementById("list");
const sales = document.getElementById("sales");
const notice = document.getElementById("notice");
const noticeText = document.getElementById("notice-text");
const admin = document.getElementById("admin");
const form = document.getElementById("login");
const logout = document.getElementById("logout");
const message = document.getElementById("message");
const add = document.getElementById("add");
const addTitle = document.getElementById("add-title");
const addSubmit = document.getElementById("add-submit");
const addCancel = document.getElementById("add-cancel");
const addDialog = document.getElementById("add-dialog");
const adminBar = document.getElementById("admin-bar");
const past = document.getElementById("past");
const todo = document.getElementById("todo");
const pastList = document.getElementById("past-list");
const personDialog = document.getElementById("person-dialog");
const personForm = document.getElementById("person-form");
let personLessonId = null; // 参加者を足す予定のid

// ===== 今の状態 =====
let accessToken = null; // ログイン中の通行証（約1時間で切れる）
let refreshToken = null; // 通行証を作り直すための引換券
let editingId = null; // 編集中の予定のid。null のときは「追加」
let lessonsNow = []; // 最後に読み込んだ予定（案内文とCSVで使う）
let loaded = false; // 一度でも一覧を表示できたか
const openIds = new Set(); // 参加者の欄を開いている予定のid

// 画面の下に数秒だけお知らせを出す
let messageTimer = null;
function say(text) {
  message.textContent = text;
  document.querySelectorAll("dialog[open] .dialog-note").forEach((note) => (note.textContent = text));
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => (message.textContent = ""), 5000);
}

// 今日の日付を "2026-12-28" の形で
function today() {
  return new Date().toLocaleDateString("sv-SE");
}

// ===== 通信の共通部品 =====
// ログイン中なら通行証を付けて送る。期限切れ（401）なら通行証を作り直して、もう一度だけ送る
async function api(path, options = {}) {
  const send = () =>
    fetch(`${SUPABASE_URL}${path}`, {
      ...options,
      headers: {
        apikey: SUPABASE_KEY,
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...options.headers,
      },
    });
  let res = await send();
  if (res.status === 401 && refreshToken && (await renewToken())) res = await send();
  return res;
}

// ===== ログインの状態（v0.4、v0.11で「再読み込みしても保つ」ようにした） =====
// 引換券だけをブラウザに保存する。通行証そのものは保存しない
function setSession(data) {
  accessToken = data ? data.access_token : null;
  refreshToken = data ? data.refresh_token : null;
  try {
    if (refreshToken) localStorage.setItem(SESSION_KEY, refreshToken);
    else localStorage.removeItem(SESSION_KEY);
  } catch (error) {
    console.error(error); // 保存できない設定のブラウザでも、ログイン自体は続ける
  }
  form.hidden = !!accessToken;
  logout.hidden = !accessToken;
  admin.querySelector("summary").textContent = accessToken ? "管理メニュー" : "管理者ログイン";
}

// 引換券で新しい通行証をもらう。同時に2回走らないよう、進行中のものを使い回す
let renewing = null;
function renewToken() {
  renewing ??= (async () => {
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        if (res.status < 500) setSession(null); // 引換券が無効。覚えていた分も捨てる
        return false;
      }
      setSession(await res.json());
      return true;
    } catch (error) {
      console.error(error); // 通信できないだけなら、引換券は残しておく
      return false;
    } finally {
      renewing = null;
    }
  })();
  return renewing;
}

function signOut(text) {
  stopEdit();
  setSession(null);
  say(text);
  return showLessons();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  say("確認中…");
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
      say("ログインできません。メールとパスワードを確認してください");
      return;
    }
    setSession(await res.json());
    form.reset();
    say("ログインしました");
    await showLessons();
  } catch (error) {
    console.error(error);
    say("通信に失敗しました");
  }
});

logout.addEventListener("click", () => {
  // サーバー側の引換券も無効にする（失敗しても、この端末からは消す）
  api("/auth/v1/logout?scope=local", { method: "POST" }).catch(console.error);
  signOut("ログアウトしました");
});

// ===== 一覧の表示 =====
async function showLessons() {
  if (!loaded) list.textContent = "読み込み中…";
  try {
    // お客様は通行証なし（表示中の予定だけ届く）。管理者は通行証付き（非表示の予定も届く）
    const res = accessToken
      ? await api("/rest/v1/lessons?select=*&order=date")
      : await fetch(`${SUPABASE_URL}/rest/v1/lessons?select=*&order=date`, {
          headers: { apikey: SUPABASE_KEY },
        });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const lessons = await res.json();

    // v0.11：参加者はログイン中だけ取りに行く。表がまだ無いときは null（＋1/−1 の表示に戻る）
    const people = accessToken ? await loadParticipants() : null;
    const isAdmin = !!accessToken;
    lessonsNow = lessons;

    adminBar.hidden = !isAdmin;
    notice.hidden = !isAdmin;
    sales.hidden = !isAdmin;
    todo.hidden = !isAdmin;
    if (isAdmin) showSales(lessons);

    // v0.14：今日以降は上の一覧、終わったものは「過去のレッスン」へ分ける
    const coming = lessons.filter((lesson) => lesson.date >= today() && (isAdmin || lesson.is_public !== false));
    const done = lessons.filter((lesson) => lesson.date < today()).reverse(); // 新しい順
    const groups = byTheme(coming);
    past.hidden = !isAdmin || !done.length;
    pastList.replaceChildren(
      ...(isAdmin ? [...byTheme(done)].map(([theme, dates]) => themeCard(theme, dates, people, true)) : [])
    );

    const items = [];
    if (isAdmin && people === null) {
      const note = document.createElement("li");
      note.className = "office";
      note.textContent =
        "参加者の表がまだ使えないため、申込数は ＋1 / −1 で変更します（Supabase の設定が必要です）";
      items.push(note);
    }
    for (const [theme, dates] of groups) items.push(themeCard(theme, dates, people, isAdmin));
    if (!groups.size) {
      const empty = document.createElement("li");
      empty.textContent = "これからの予定は、決まり次第こちらに掲載します";
      items.push(empty);
    }
    // 新しい表示が全部できてから入れ替える（押すたびに画面が消えたり、位置が飛んだりしない）
    list.replaceChildren(...items);
    loaded = true;
    if (isAdmin) showTodo(coming);
  } catch (error) {
    console.error(error);
    list.textContent = "日程を読み込めませんでした。時間をおいて開き直してください";
    loaded = false;
  }
}

// v0.9：同じテーマの予定をひとまとめにする（届いた順を保つ）
function byTheme(lessons) {
  const groups = new Map();
  for (const lesson of lessons) {
    if (!groups.has(lesson.theme)) groups.set(lesson.theme, []);
    groups.get(lesson.theme).push(lesson);
  }
  return groups;
}

async function loadParticipants() {
  try {
    const res = await api("/rest/v1/participants?select=*&order=created_at");
    return res.ok ? await res.json() : null;
  } catch (error) {
    console.error(error);
    return null;
  }
}

// 写真がまだ無いときに出す絵（ティーカップ）
const CUP = `<svg viewBox="0 0 96 96" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 40h46v12a23 23 0 0 1-46 0z"/><path d="M66 44h6a8 8 0 0 1 0 16h-8"/><path d="M14 80h58"/><path d="M36 28c-4-5 4-7 0-12M50 28c-4-5 4-7 0-12"/></svg>`;

// v0.11：テーマ1つ分（写真、テーマ名、候補日）
function themeCard(theme, dates, people, isAdmin) {
  const item = document.createElement("li");
  item.className = "lesson";

  const stage = document.createElement("div");
  stage.className = "stage";

  const photo = document.createElement("div");
  photo.className = "photo";
  // 写真は、テーマの中で最初に見つかったものを使う
  const url = dates.map((lesson) => lesson.photo).find((value) => value);
  if (typeof url === "string" && url.startsWith("https://")) {
    const image = document.createElement("img");
    image.src = url;
    image.alt = `${theme}の写真`;
    image.loading = "lazy";
    photo.append(image);
  } else {
    const blank = document.createElement("div");
    blank.className = "no-photo";
    blank.innerHTML = CUP; // 自分で書いた決まった絵だけ。入力された文字は innerHTML に入れない
    blank.append("写真は準備中です");
    photo.append(blank);
  }

  const title = document.createElement("h2");
  title.className = "title";
  title.textContent = theme;
  stage.append(photo, title);

  // 時間と料金が候補日すべてで同じなら、1回だけ書く
  const same = dates.every((lesson) => timeAndFee(lesson) === timeAndFee(dates[0]));
  const meta = document.createElement("p");
  meta.className = "meta";
  meta.textContent = monthLabel(dates) + (same ? `　${timeAndFee(dates[0])}` : "");

  const days = document.createElement("ul");
  days.className = "dates";
  for (const lesson of dates) {
    const row = document.createElement("li");

    const day = document.createElement("span");
    day.className = "day";
    day.textContent = dayLabel(lesson.date);

    // v0.2：残席は保存せず、毎回計算する
    const left = lesson.capacity - lesson.booked;
    const seats = document.createElement("span");
    seats.className = left <= 0 ? "seats full" : left <= 2 ? "seats few" : "seats";
    seats.textContent = left <= 0 ? "満席" : `残席${left}名`;
    row.append(day, seats);
    if (isAdmin && lesson.is_public === false) {
      const badge = document.createElement("span");
      badge.className = "secret";
      badge.textContent = "非表示";
      day.append(badge);
    }

    if (!same) {
      const each = document.createElement("span");
      each.className = "each";
      each.textContent = timeAndFee(lesson);
      row.append(each);
    }
    if (isAdmin) row.append(dateTools(lesson, people));
    days.append(row);
  }
  item.append(stage, meta, days);

  // v0.14：テーマごとの「参加を希望する」。押すと、そのテーマの申込画面に移る
  if (!isAdmin) {
    const open = dates.some((lesson) => lesson.booked < lesson.capacity);
    const join = document.createElement(open ? "a" : "p");
    join.className = open ? "apply" : "apply closed";
    join.textContent = open ? "このレッスンに参加を希望する" : "すべての日程が満席です";
    if (open) join.href = `reserve.html?theme=${encodeURIComponent(theme)}`;
    item.append(join);
  }

  if (LINE_URL) {
    const apply = document.createElement("a");
    apply.className = "apply";
    apply.href = LINE_URL;
    apply.textContent = "LINEで申し込む";
    item.append(apply);
  }

  // 写真の入れ替え（管理者だけ。photo の列ができてから使える）
  if (isAdmin && "photo" in dates[0]) {
    const pick = document.createElement("label");
    pick.className = "photo-pick";
    pick.textContent = url ? "写真を入れ替える" : "写真を選ぶ";
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.hidden = true;
    input.addEventListener("change", () => {
      if (input.files[0]) uploadPhoto(input.files[0], dates);
    });
    pick.append(input);
    item.append(pick);
  }
  return item;
}

// 管理者用：候補日1つ分の操作（参加者、編集、削除）
function dateTools(lesson, people) {
  const tools = document.createElement("div");
  tools.className = "tools";

  if (people) {
    // v0.11：参加者の名前で管理する。申込数はデータベースが自動で数える
    const mine = people.filter((person) => person.lesson_id === lesson.id);
    const box = document.createElement("details");
    box.open = openIds.has(lesson.id);
    box.addEventListener("toggle", () => {
      if (box.open) openIds.add(lesson.id);
      else openIds.delete(lesson.id);
    });
    const summary = document.createElement("summary");
    summary.textContent = `参加者 ${mine.length}名／定員 ${lesson.capacity}名`;
    box.append(summary);

    const names = document.createElement("ul");
    names.className = "people";
    for (const person of mine) {
      const line = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = person.name;
      if (person.note) {
        const note = document.createElement("small");
        note.textContent = `　${person.note}`;
        label.append(note);
      }
      const out = document.createElement("button");
      out.type = "button";
      out.textContent = "外す";
      out.addEventListener("click", () => {
        if (confirm(`${person.name} さんを ${lesson.date} の参加者から外しますか？`)) {
          save(`participants?id=eq.${person.id}`, "DELETE");
        }
      });
      line.append(label, out);
      names.append(line);
    }
    box.append(names);

    // v0.14：参加者の追加は、ボタンを押してモーダルで入力する
    const full = mine.length >= lesson.capacity;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = full ? "満席です" : "＋ 参加者を追加";
    button.disabled = full;
    button.addEventListener("click", () => openPerson(lesson));
    box.append(button);
    tools.append(box);
  }

  const row = document.createElement("div");
  row.className = "row";

  if (!people) {
    // v0.5：参加者の表が無いあいだは、これまで通り ＋1 / −1 で申込数を変える
    const count = document.createElement("span");
    count.textContent = `申込${lesson.booked}名`;
    row.append(count);
    for (const step of [1, -1]) {
      const button = document.createElement("button");
      button.type = "button";
      const next = lesson.booked + step;
      button.textContent = step > 0 ? "＋1" : "−1";
      button.disabled = next < 0 || next > lesson.capacity;
      button.addEventListener("click", () => changeBooked(lesson, next));
      row.append(button);
    }
  }

  // v0.8：編集ボタン。押すと下のフォームにこの予定の内容が入る
  const edit = document.createElement("button");
  edit.type = "button";
  edit.textContent = "予定を編集";
  edit.addEventListener("click", () => startEdit(lesson));

  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "予定を削除";
  remove.addEventListener("click", () => {
    const extra = people ? "参加者の登録も一緒に消えます。" : "";
    if (confirm(`${lesson.date} の予定を削除しますか？${extra}元に戻せません。`)) {
      if (editingId === lesson.id) stopEdit(); // 編集中の予定を消すなら編集もやめる
      save(`lessons?id=eq.${lesson.id}`, "DELETE");
    }
  });
  // v0.14：お客様のページに出すかどうか
  if ("is_public" in lesson && lesson.date >= today()) {
    const shown = lesson.is_public !== false;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.textContent = shown ? "お客様から隠す" : "お客様に表示する";
    toggle.addEventListener("click", () =>
      save(`lessons?id=eq.${lesson.id}`, "PATCH", { is_public: !shown })
    );
    row.append(toggle);
  }
  row.append(edit, remove);
  tools.append(row);
  return tools;
}

// ===== 表示用の小さな部品（v0.9） =====
// "11:30:00" → "11:30〜14:30　7,700円"
function timeAndFee(lesson) {
  return `${lesson.start.slice(0, 5)}〜${lesson.end.slice(0, 5)}　${lesson.fee.toLocaleString()}円`;
}

// "2027-02-13" → "2月13日（土）"
function dayLabel(text) {
  const [year, month, day] = text.split("-").map(Number);
  const week = "日月火水木金土"[new Date(year, month - 1, day).getDay()];
  return `${month}月${day}日（${week}）`;
}

// 候補日の月を並べる。例："2027年1月・2月"
function monthLabel(dates) {
  const parts = [];
  let lastYear = null;
  let lastMonth = null;
  for (const lesson of dates) {
    const [year, month] = lesson.date.split("-");
    if (year === lastYear && month === lastMonth) continue;
    parts.push(year === lastYear ? `${Number(month)}月` : `${year}年${Number(month)}月`);
    lastYear = year;
    lastMonth = month;
  }
  return parts.join("・");
}

// ===== 書き込み =====
// 連打で二重に送らないよう、保存中は一覧のボタンを全部止める
function lockButtons() {
  list.querySelectorAll("button").forEach((button) => (button.disabled = true));
}

// v0.5：申込数を書き換える（参加者の表が無いあいだだけ使う）
async function changeBooked(lesson, next) {
  say("保存中…");
  lockButtons();
  try {
    // booked が画面で見た値のままのときだけ更新する（2人の同時操作への備え）
    const res = await api(`/rest/v1/lessons?id=eq.${lesson.id}&booked=eq.${lesson.booked}`, {
      method: "PATCH",
      body: JSON.stringify({ booked: next }),
    });
    if (res.status === 401) return signOut("時間が経ったので、もう一度ログインしてください");
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const rows = await res.json();
    say(rows.length ? "保存しました" : "保存できませんでした。最新の表示を確認してください");
  } catch (error) {
    console.error(error);
    say("保存に失敗しました");
  }
  await showLessons();
}

// v0.6：追加・更新・削除の共通部品。path は "lessons?id=eq.3" や "participants" のように渡す
async function save(path, method, body) {
  say("保存中…");
  lockButtons();
  let ok = false;
  try {
    const res = await api(`/rest/v1/${path}`, { method, body: body && JSON.stringify(body) });
    if (res.status === 401) {
      await signOut("時間が経ったので、もう一度ログインしてください");
      return false;
    }
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      // P0001 は、データベース側のルール（満席など）で断られたときの番号。理由をそのまま出す
      if (error.code === "P0001") say(error.message);
      else throw new Error(`${res.status} ${JSON.stringify(error)}`);
    } else {
      ok = (await res.json()).length > 0;
      say(ok ? "保存しました" : "保存できませんでした。権限を確認してください");
    }
  } catch (error) {
    console.error(error);
    say("保存に失敗しました");
  }
  await showLessons();
  return ok;
}

// ===== 予定の追加と編集（v0.6、v0.8） =====
add.addEventListener("submit", async (event) => {
  event.preventDefault();
  addSubmit.disabled = true;
  const data = Object.fromEntries(new FormData(add));
  data.capacity = Number(data.capacity);
  data.fee = Number(data.fee);
  delete data.is_public;
  if (hasVisibility()) data.is_public = add.elements.is_public.checked;
  // 編集中なら、その1件を書き換える（PATCH）。そうでなければ新しく足す（POST）
  // 申込数（booked）は送らないので、編集しても申込数は変わらない
  const ok =
    editingId === null
      ? await save("lessons", "POST", data)
      : await save(`lessons?id=eq.${editingId}`, "PATCH", data);
  if (ok) stopEdit();
  addSubmit.disabled = false;
});

// 追加フォームを「編集」用に切り替えて使い回す
function startEdit(lesson) {
  editingId = lesson.id;
  add.elements.date.value = lesson.date;
  add.elements.theme.value = lesson.theme;
  add.elements.capacity.value = lesson.capacity;
  add.elements.capacity.min = Math.max(lesson.booked, 1); // 定員は申込数より少なくできない
  add.elements.start.value = lesson.start.slice(0, 5); // "11:30:00" でも "11:30" にそろえる
  add.elements.end.value = lesson.end.slice(0, 5);
  add.elements.fee.value = lesson.fee;
  add.elements.is_public.checked = lesson.is_public !== false;
  addTitle.textContent = `予定を編集（${lesson.date}）`;
  addSubmit.textContent = "更新する";
  openDialog(addDialog);
  add.elements.theme.focus();
}

// フォームを「追加」用に戻す
function stopEdit() {
  editingId = null;
  add.reset();
  add.elements.capacity.min = 1;
  addTitle.textContent = "予定を追加";
  addSubmit.textContent = "追加する";
  if (addDialog.open) addDialog.close();
}

addCancel.addEventListener("click", stopEdit);

// ===== モーダル（v0.14） =====
// 表示・非表示の項目がDBにあるか（visibility.sql の実行前は false）
function hasVisibility() {
  return lessonsNow.length > 0 && "is_public" in lessonsNow[0];
}
function openDialog(dialog) {
  document.getElementById("public-row").hidden = !hasVisibility();
  dialog.querySelector(".dialog-note").textContent = "";
  dialog.showModal();
}
// 外側の暗い所を押したら閉じる
for (const dialog of [addDialog, personDialog]) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}
// Escキーや外側で閉じたときも、編集の状態を戻す
addDialog.addEventListener("close", () => {
  if (editingId !== null) stopEdit();
});

document.getElementById("add-open").addEventListener("click", () => {
  stopEdit();
  openDialog(addDialog);
  add.elements.date.focus();
});

function openPerson(lesson) {
  personLessonId = lesson.id;
  personForm.reset();
  document.getElementById("person-title").textContent = `${dayLabel(lesson.date)} の参加者を追加`;
  openDialog(personDialog);
  personForm.elements.name.focus();
}
document.getElementById("person-cancel").addEventListener("click", () => personDialog.close());
personForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = personForm.elements.name.value.trim();
  if (!name) return;
  const button = personForm.querySelector("button:not([type])");
  button.disabled = true;
  const ok = await save("participants", "POST", {
    lesson_id: personLessonId,
    name,
    note: personForm.elements.note.value.trim(),
  });
  button.disabled = false;
  if (ok) personDialog.close();
});

// ===== 写真（v0.11） =====
// スマホの写真は大きい（数MB）ので、長い辺を1600pxに縮めたJPEGに作り直す。
// 作り直すと、写真に埋め込まれた撮影場所などの情報も一緒に消える
function shrink(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(image.src);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("写真を変換できません"))),
        "image/jpeg",
        0.82
      );
    };
    image.onerror = () => reject(new Error("写真を読み込めません"));
    image.src = URL.createObjectURL(file);
  });
}

// 写真を置き場所に送り、その住所（URL）をテーマの全候補日に書き込む
async function uploadPhoto(file, dates) {
  say("写真を送っています…");
  lockButtons();
  try {
    const blob = await shrink(file);
    const name = `${Date.now()}.jpg`; // 毎回ちがう名前にして、古い写真を上書きしない
    const res = await api(`/storage/v1/object/${PHOTO_BUCKET}/${name}`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: blob,
    });
    if (res.status === 401) return signOut("時間が経ったので、もう一度ログインしてください");
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const url = `${SUPABASE_URL}/storage/v1/object/public/${PHOTO_BUCKET}/${name}`;
    const ids = dates.map((lesson) => lesson.id).join(",");
    await save(`lessons?id=in.(${ids})`, "PATCH", { photo: url });
  } catch (error) {
    console.error(error);
    say("写真を送れませんでした");
    await showLessons();
  }
}

// ===== 売上見込み（v0.7）とCSV（v0.10） =====
function showSales(lessons) {
  const months = {};
  for (const lesson of lessons) {
    const month = lesson.date.slice(0, 7); // "2027-02-13" → "2027-02"
    months[month] ??= { people: 0, yen: 0 };
    months[month].people += lesson.booked;
    months[month].yen += lesson.fee * lesson.booked;
  }
  const title = document.createElement("h2");
  title.textContent = "月ごとの売上見込み";
  sales.replaceChildren(title);
  for (const [month, total] of Object.entries(months)) {
    const [year, m] = month.split("-");
    const row = document.createElement("p");
    row.textContent = `${year}年${Number(m)}月　申込${total.people}名　${total.yen.toLocaleString()}円`;
    sales.append(row);
  }
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "CSVをダウンロード";
  button.addEventListener("click", () => downloadCsv(lessons));
  sales.append(button);
}

// 売上見込みをCSV（Excelで開ける表）にして、ファイルとして渡す
function downloadCsv(lessons) {
  const rows = [["開催月", "開催日", "テーマ", "定員", "申込数", "料金", "売上見込み"]];
  let people = 0;
  let yen = 0;
  for (const lesson of lessons) {
    const [year, month] = lesson.date.split("-");
    const amount = lesson.fee * lesson.booked;
    rows.push([
      `${year}年${Number(month)}月`,
      lesson.date,
      lesson.theme,
      lesson.capacity,
      lesson.booked,
      lesson.fee,
      amount,
    ]);
    people += lesson.booked;
    yen += amount;
  }
  rows.push(["合計", "", "", "", people, "", yen]);

  // CSVの決まり：マスは , で区切り、行は改行で区切る。
  // 文字の中に , や " があっても壊れないよう、1マスずつ " で囲む（中の " は "" にする）
  const text = rows
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
    .join("\r\n");

  // 先頭の \uFEFF は、Excelで日本語が文字化けしないための目印
  const blob = new Blob(["\uFEFF" + text], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `tea-lesson-sales-${today()}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// ===== LINE用の案内文（v0.11） =====
// 今日以降の日程と残席から、LINEに貼れる文面を作る
function noticeMessage(lessons) {
  // 非表示のレッスンは案内文に入れない
  const coming = lessons.filter((lesson) => lesson.date >= today() && lesson.is_public !== false);
  const groups = byTheme(coming);
  // 時間と料金が全部同じなら最後に1回だけ、違うならテーマや日ごとに書く
  const allSame = coming.every((lesson) => timeAndFee(lesson) === timeAndFee(coming[0]));
  const lines = ["最新の日程と現在の残席状況をご案内いたします。", "", "━━━━━━━━━━"];
  for (const [theme, dates] of groups) {
    const same = dates.every((lesson) => timeAndFee(lesson) === timeAndFee(dates[0]));
    lines.push("", `■ ${monthLabel(dates)}｜${theme}`);
    if (!allSame && same) lines.push(timeAndFee(dates[0]));
    for (const lesson of dates) {
      const left = lesson.capacity - lesson.booked;
      const seats = left <= 0 ? "🈵" : `残席${left}名`;
      lines.push(`${dayLabel(lesson.date)} ${seats}` + (same ? "" : `　${timeAndFee(lesson)}`));
    }
  }
  lines.push("", "━━━━━━━━━━");
  if (allSame && coming.length) {
    const first = coming[0];
    lines.push(
      "",
      "【時間・レッスンフィー】",
      `・時間：${first.start.slice(0, 5)}〜${first.end.slice(0, 5)}`,
      `・レッスンフィー：${first.fee.toLocaleString()}円`
    );
  }
  return lines.join("\n");
}

document.getElementById("notice-make").addEventListener("click", async () => {
  noticeText.value = noticeMessage(lessonsNow);
  noticeText.hidden = false;
  try {
    await navigator.clipboard.writeText(noticeText.value);
    say("コピーしました。LINEに貼り付けてください");
  } catch (error) {
    console.error(error);
    noticeText.select();
    say("自動でコピーできませんでした。文面を長押ししてコピーしてください");
  }
});

// ===== はじめに動くところ =====
// 前にログインした端末なら、覚えていた引換券でログインし直してから一覧を出す
async function start() {
  let saved = null;
  try {
    saved = localStorage.getItem(SESSION_KEY);
  } catch (error) {
    console.error(error);
  }
  if (saved) {
    refreshToken = saved;
    if (!(await renewToken()) && !refreshToken) say("時間が経ったので、もう一度ログインしてください");
  }
  await showLessons();
}

start();

// ===== やること（v0.14）：データから自動で作る =====
function daysUntil(text) {
  const [y, m, d] = text.split("-").map(Number);
  const now = new Date();
  return Math.round((new Date(y, m - 1, d) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}

let todoRound = 0;
async function showTodo(coming) {
  const round = ++todoRound;
  const tasks = []; // [急ぎ度, 文, 開くテーマ]

  // 参加希望（reserve.sql の実行前は数えない）
  try {
    const res = await api("/rest/v1/reservations?select=lesson_id");
    if (res.ok) {
      const count = (await res.json()).length;
      if (count) tasks.push([0, `参加希望が${count}件届いています。確定か見送りを選んで、LINEで返事をしましょう`, null]);
    }
  } catch (error) {
    console.error(error);
  }

  for (const lesson of coming) {
    const days = daysUntil(lesson.date);
    const left = lesson.capacity - lesson.booked;
    const when = dayLabel(lesson.date);
    if (lesson.is_public === false) {
      tasks.push([1, `${when}「${lesson.theme}」は非表示のままです。公開する準備はできていますか`, lesson.theme]);
    } else if (days <= 7) {
      tasks.push([1, `あと${days}日：${when}「${lesson.theme}」（参加${lesson.booked}名）の準備と、参加者へのリマインド`, lesson.theme]);
    } else if (days <= 21 && left > 0) {
      tasks.push([2, `${when}「${lesson.theme}」に残席${left}名。LINEで案内を送りましょう`, lesson.theme]);
    }
  }
  for (const [theme, dates] of byTheme(coming)) {
    if ("photo" in dates[0] && !dates.some((lesson) => lesson.photo)) {
      tasks.push([3, `「${theme}」の写真がまだありません`, theme]);
    }
  }
  if (round !== todoRound || !accessToken) return;

  const title = document.createElement("h2");
  title.textContent = tasks.length ? `やること ${tasks.length}件` : "やること";
  const items = tasks
    .sort((a, b) => a[0] - b[0])
    .map(([level, text, theme]) => {
      const item = document.createElement(theme ? "a" : "p");
      item.className = `task level${level}`;
      item.textContent = text;
      if (theme) item.href = "#" + encodeURIComponent(theme); // そのテーマの画面へ
      return item;
    });
  if (!items.length) {
    const none = document.createElement("p");
    none.className = "task none";
    none.textContent = "今やることはありません";
    items.push(none);
  }
  todo.replaceChildren(title, ...items);
}
