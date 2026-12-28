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
let peopleNow = null; // 最後に読み込んだ参加者（重複の確認で使う）
let customersNow = []; // お客様（顧客マスタ）。v0.17
let fillingId = null; // 「名前を入れる」で書き換える参加者のid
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
  // v0.18：ログイン中かどうかで、ログインの欄と管理の画面を切り替える（style.css が見る）
  document.body.classList.toggle("signed-in", !!accessToken);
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
    // v0.17：テーマの名前・説明・写真は themes の表から一緒に受け取る
    const query = "/rest/v1/lessons?select=*,themes(id,name,description,details,photo,fee,theme_photos(id,url,sort_order))&order=date";
    const res = accessToken
      ? await api(query)
      : await fetch(`${SUPABASE_URL}${query}`, { headers: { apikey: SUPABASE_KEY } });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const lessons = (await res.json()).map(flattenLesson);

    // v0.11：参加者はログイン中だけ取りに行く。表がまだ無いときは null（＋1/−1 の表示に戻る）
    const people = accessToken ? await loadParticipants() : null;
    if (accessToken) customersNow = await loadCustomers();
    const isAdmin = !!accessToken;
    lessonsNow = lessons;
    peopleNow = people;

    adminBar.hidden = !isAdmin;
    notice.hidden = true; // v0.17.1：LINE用の案内文はいったん非表示（READMEの「今後の予定」に記載）
    sales.hidden = !isAdmin;
    todo.hidden = !isAdmin;
    if (isAdmin) showSales(lessons);

    // v0.14：今日以降は上の一覧、終わったものは「過去のレッスン」へ分ける
    const coming = lessons.filter((lesson) => lesson.date >= today() && (isAdmin || lesson.is_public !== false));
    const done = lessons.filter((lesson) => lesson.date < today()).reverse(); // 新しい順
    const groups = byTheme(coming);
    past.hidden = !isAdmin || !done.length;
    pastList.replaceChildren(
      ...(isAdmin ? [...byTheme(done)].map(([theme, dates]) => pastItem(theme, dates, people)) : [])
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
    if (isAdmin) {
      showAgenda(coming, people ?? []);
      showTodo(coming);
    }
  } catch (error) {
    console.error(error);
    list.textContent = "日程を読み込めませんでした。時間をおいて開き直してください";
    loaded = false;
  }
}

// v0.21：過去のレッスンは、お客様向けの「これまでのレッスン」と同じ見え方にする。
// 「変更する」を押したときだけ、参加者や編集・削除などの操作を開く
const pastOpen = new Set(); // 操作を開いているテーマ（保存して作り直しても開いたままにする）
function pastItem(theme, dates, people) {
  const item = document.createElement("li");
  item.className = "past-item";
  const card = document.createElement("div");
  card.className = "archive-item";
  if (dates[0].photo) {
    const image = document.createElement("img");
    image.src = dates[0].photo;
    image.alt = "";
    image.loading = "lazy";
    card.append(image);
  }
  const text = document.createElement("div");
  text.className = "archive-text";
  const when = document.createElement("small");
  when.textContent = [...dates].reverse().map((lesson) => dayLabel(lesson.date)).join("・");
  const name = document.createElement("h3");
  name.textContent = theme;
  text.append(when, name);
  if (dates[0].description) {
    const desc = document.createElement("p");
    desc.textContent = dates[0].description;
    text.append(desc);
  }
  const people_ = (people ?? []).filter((person) => dates.some((lesson) => lesson.id === person.lesson_id) && person.status === "confirmed").length;
  const count = document.createElement("small");
  count.textContent = `参加 ${people_}名`;
  text.append(count);
  card.append(text);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "past-edit";
  const open = pastOpen.has(theme);
  toggle.textContent = open ? "閉じる" : "変更する";
  toggle.setAttribute("aria-expanded", String(open));
  const tools = document.createElement("ul");
  tools.className = "past-tools";
  tools.hidden = !open;
  if (open) tools.append(themeCard(theme, dates, people, true));
  toggle.addEventListener("click", () => {
    if (pastOpen.has(theme)) pastOpen.delete(theme);
    else pastOpen.add(theme);
    const now = pastOpen.has(theme);
    toggle.textContent = now ? "閉じる" : "変更する";
    toggle.setAttribute("aria-expanded", String(now));
    tools.hidden = !now;
    if (now && !tools.children.length) tools.append(themeCard(theme, dates, peopleNow, true));
  });
  item.append(card, toggle, tools);
  return item;
}

// ===== 日付順の予定（v0.24）：いつ、誰が来るかを、開かずに見られる =====
const isUnnamed = (person) => !person.customer_id && person.name === "（名前未登録）";
function namesButton(lesson, unnamed) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = unnamed ? "お名前をまとめて入力" : "まとめて追加";
  button.addEventListener("click", () => openNames(lesson));
  return button;
}
function showAgenda(coming, people) {
  const make = (tag, className, text) =>
    Object.assign(document.createElement(tag), { className, ...(text === undefined ? {} : { textContent: text }) });
  const parts = [];
  let month = "";
  for (const lesson of coming) {
    const key = lesson.date.slice(0, 7);
    if (key !== month) {
      month = key;
      parts.push(make("h2", "agenda-month", monthName(key)));
    }
    const mine = people.filter((person) => person.lesson_id === lesson.id && person.status === "confirmed");
    const unnamed = mine.filter(isUnnamed).length;
    const left = lesson.capacity - lesson.booked;
    const card = make("article", "agenda-card");
    const head = make("div", "agenda-head");
    head.append(
      make("strong", "day", dayLabel(lesson.date)),
      make("span", left <= 0 ? "seats full" : left <= 2 ? "seats few" : "seats", `${lesson.booked}/${lesson.capacity}名${left <= 0 ? "・満席" : ""}`)
    );
    card.append(head, make("p", "agenda-theme", lesson.theme), make("p", "agenda-time", timeLabel(lesson)));
    const marks = make("p", "agenda-marks");
    if (lesson.is_public === false) marks.append(make("span", "secret", "ページに載せていません"));
    if (lesson.extra && left > 0) marks.append(make("span", "mark-extra", "追加募集中"));
    const asked = make("a", "asked"); // この日に来ている申し込みの数（requests.js が入れる）
    asked.href = "#requests";
    asked.dataset.lesson = lesson.id;
    asked.hidden = true;
    marks.append(asked);
    card.append(marks);
    const who = make("p", "who-comes");
    for (const person of mine.filter((person) => !isUnnamed(person))) {
      const chip = make(person.customer_id ? "a" : "span", "who-chip", person.name);
      if (person.customer_id) chip.href = `#customer-${person.customer_id}`;
      who.append(chip);
    }
    if (unnamed) who.append(make("span", "who-chip unnamed", `名前未登録 ${unnamed}名`));
    if (!mine.length) who.textContent = "まだ参加者はいません";
    const row = make("div", "row");
    if (unnamed || left > 0) row.append(namesButton(lesson, unnamed));
    const more = make("a", "button-link", "参加者・内容を直す");
    more.href = "#" + encodeURIComponent(lesson.theme);
    more.addEventListener("click", () => openIds.add(lesson.id)); // 移った先で、この日の参加者を開いておく
    more.addEventListener("click", () => setTimeout(showLessons));
    row.append(more);
    card.append(who, row);
    parts.push(card);
  }
  if (!coming.length) parts.push(make("p", "hint", "これからの予定はありません。「＋ 予定を追加」から登録できます。"));
  document.getElementById("agenda").replaceChildren(...parts);
  paintAsked();
}
// v0.29：一斉募集で日にちを割り振るときのために、日ごとの申し込みの数を出す
let askedCounts = new Map();
function paintAsked() {
  for (const node of document.querySelectorAll("#agenda .asked")) {
    const count = askedCounts.get(Number(node.dataset.lesson)) ?? 0;
    node.hidden = !count;
    node.textContent = `返事待ちの申し込み ${count}名`;
  }
}
document.getElementById("lesson-switch").addEventListener("click", (event) => {
  const by = event.target.dataset?.by;
  if (!by) return;
  document.body.dataset.lessons = by;
  for (const chip of document.querySelectorAll("#lesson-switch .chip")) {
    chip.classList.toggle("on", chip.dataset.by === by);
    chip.setAttribute("aria-pressed", String(chip.dataset.by === by));
  }
});

// v0.9：同じテーマの予定をひとまとめにする（届いた順を保つ）
function byTheme(lessons) {
  const groups = new Map();
  for (const lesson of lessons) {
    if (!groups.has(lesson.theme)) groups.set(lesson.theme, []);
    groups.get(lesson.theme).push(lesson);
  }
  return groups;
}

// v0.17：予定にテーマの情報を重ねて、これまでと同じ形（lesson.theme など）で使えるようにする
function flattenLesson(lesson) {
  const theme = lesson.themes;
  if (!theme) return lesson;
  const { themes, ...rest } = lesson;
  // v0.19：写真は複数枚（並び順 → 登録順）。写真の表ができる前の1枚にも対応
  const photos = (theme.theme_photos ?? [])
    .filter((photo) => typeof photo.url === "string" && photo.url.startsWith("https://"))
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  if (!photos.length && theme.photo) photos.push({ id: null, url: theme.photo });
  return {
    ...rest,
    theme: theme.name,
    description: theme.description,
    details: theme.details ?? "",
    themeFee: theme.fee ?? rest.fee, // v0.28：料金はテーマで1つ。lesson.fee は、その日の料金の控え
    photos,
    photo: photos[0]?.url ?? null,
  };
}

async function loadCustomers() {
  try {
    const res = await api("/rest/v1/customers?select=id,name,memo,line_name,phone4,heard,referrer&order=name");
    return res.ok ? await res.json() : [];
  } catch (error) {
    console.error(error);
    return [];
  }
}

// v0.20：名前を照らし合わせるときは、空白（全角・半角）を無視する（「山田 花子」と「山田花子」を同じ方に）
function sameName(a, b) {
  const plain = (text) => String(text ?? "").replace(/[\s\u3000]/g, "");
  return plain(a) !== "" && plain(a) === plain(b);
}

// 名前からお客様を探し、いなければ新しく登録してidを返す（「（名前未登録）」は null）
async function customerIdFor(name) {
  if (name === "（名前未登録）") return null;
  const same = customersNow.filter((customer) => sameName(customer.name, name));
  if (same.length) return same[0].id;
  const res = await api("/rest/v1/customers", { method: "POST", body: JSON.stringify({ name }) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const created = (await res.json())[0];
  customersNow.push(created);
  return created.id;
}

async function loadParticipants() {
  try {
    // v0.17：お客様の名前を一緒に受け取る。表示はお客様の名前を優先する
    const res = await api("/rest/v1/participants?select=*,customers(id,name)&order=created_at");
    if (!res.ok) return null;
    return (await res.json()).map(({ customers, ...person }) => ({
      ...person,
      name: customers?.name ?? person.name,
      status: person.status ?? "confirmed",
    }));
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

  // v0.19：写真はテーマに何枚でも。2枚以上なら自動で横に切り替わる
  const photos = dates[0].photos ?? [];
  const url = photos[0]?.url;
  let photo = document.createElement("div");
  photo.className = "photo";
  if (photos.length) {
    photo = makeCarousel(photos.map((item) => item.url), `${theme}の写真`);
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

  // v0.28：料金は見出しに1回だけ。時間と定員は日ごとに書く
  const meta = document.createElement("p");
  meta.className = "meta";
  meta.textContent = `${monthLabel(dates)}　${dates[0].themeFee.toLocaleString()}円`;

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
      badge.textContent = "ページに載せていません";
      day.append(badge);
    }

    const each = document.createElement("span");
    each.className = "each";
    each.textContent = `${timeLabel(lesson)}・定員${lesson.capacity}名`;
    row.append(each);
    if (isAdmin) row.append(dateTools(lesson, people));
    days.append(row);
  }
  // v0.16：説明文（テーマの中で最初に見つかったもの）
  const text = dates.map((lesson) => lesson.description).find((value) => value);
  const desc = document.createElement("p");
  desc.className = "desc";
  desc.textContent = text ?? "";
  item.append(stage, meta);
  if (text) item.append(desc);
  // v0.19：レッスンの詳細（内容、メニュー、持ち物など）
  if (dates[0].details) {
    const more = document.createElement("div");
    more.className = "details";
    const head = document.createElement("h3");
    head.textContent = "レッスンの詳細";
    const body = document.createElement("p");
    body.textContent = dates[0].details;
    more.append(head, body);
    item.append(more);
  }
  item.append(days);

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

  // v0.21：同じテーマの日程を足す（終わったテーマにも使える）
  if (isAdmin) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "add-theme-date";
    more.textContent = "＋ このテーマに日程を追加";
    more.addEventListener("click", () => openAddForTheme(dates[dates.length - 1]));
    item.append(more);
  }

  // v0.19：写真の管理（管理者だけ）。何枚でも選べて、1枚ずつ外せる
  if (isAdmin) {
    const box = document.createElement("div");
    box.className = "photo-manage";
    const strip = document.createElement("div");
    strip.className = "photo-strip";
    photos.forEach((item, index) => {
      if (!item.id) return; // 写真の表に移る前の1枚は、ここでは扱わない
      const thumb = document.createElement("div");
      thumb.className = "thumb";
      const image = document.createElement("img");
      image.src = item.url;
      image.alt = `${index + 1}枚目`;
      image.loading = "lazy";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "thumb-remove";
      remove.setAttribute("aria-label", `${index + 1}枚目の写真を外す`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        if (confirm(`${index + 1}枚目の写真を外しますか？`)) save(`theme_photos?id=eq.${item.id}`, "DELETE");
      });
      thumb.append(image, remove);
      if (index > 0) {
        const first = document.createElement("button");
        first.type = "button";
        first.className = "thumb-first";
        first.textContent = "先頭に";
        const minOrder = Math.min(...photos.map((p) => p.sort_order ?? 0));
        first.addEventListener("click", () => save(`theme_photos?id=eq.${item.id}`, "PATCH", { sort_order: minOrder - 1 }));
        thumb.append(first);
      }
      strip.append(thumb);
    });
    const pick = document.createElement("label");
    pick.className = "photo-pick";
    pick.textContent = photos.length ? "＋ 写真を追加" : "写真を選ぶ";
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true; // 何枚でもまとめて選べる
    input.hidden = true;
    input.addEventListener("change", () => {
      if (input.files.length) previewPhotos([...input.files], dates);
      input.value = ""; // 同じ写真をもう一度選べるように
    });
    pick.append(input);
    if (strip.children.length) box.append(strip);
    box.append(pick);
    if (photos.length > 1) box.append(Object.assign(document.createElement("p"), { className: "hint", textContent: "最初の1枚が一覧の写真になります。お客様のページでは自動で切り替わります" }));
    item.append(box);
  }
  return item;
}

// 管理者用：候補日1つ分の操作（参加者、編集、削除）
function dateTools(lesson, people) {
  const tools = document.createElement("div");
  tools.className = "tools";

  if (people) {
    // v0.11：参加者の名前で管理する。申込数はデータベースが自動で数える
    const all = people.filter((person) => person.lesson_id === lesson.id);
    const mine = all.filter((person) => person.status === "confirmed");
    const cancelled = all.filter((person) => person.status === "cancelled");
    const box = document.createElement("details");
    box.open = openIds.has(lesson.id);
    box.addEventListener("toggle", () => {
      if (box.open) openIds.add(lesson.id);
      else openIds.delete(lesson.id);
    });
    // v0.23：その日に来る方のお名前を、開かなくても見えるように並べる
    const who = document.createElement("p");
    who.className = "who-comes";
    const named = mine.filter((person) => !(person.name === "（名前未登録）" && !person.customer_id));
    const unnamed = mine.length - named.length;
    if (!mine.length) {
      who.textContent = "まだ参加者はいません";
    } else {
      for (const person of named) {
        const chip = document.createElement(person.customer_id ? "a" : "span");
        chip.className = "who-chip";
        chip.textContent = person.name;
        if (person.customer_id) chip.href = `#customer-${person.customer_id}`;
        who.append(chip);
      }
      if (unnamed) who.append(Object.assign(document.createElement("span"), { className: "who-chip unnamed", textContent: `名前未登録 ${unnamed}名` }));
    }
    tools.append(who);

    const summary = document.createElement("summary");
    summary.textContent = `参加者の管理（${mine.length}名／定員 ${lesson.capacity}名）`;
    box.append(summary);

    const names = document.createElement("ul");
    names.className = "people";
    for (const person of mine) {
      const line = document.createElement("li");
      const label = document.createElement(person.customer_id ? "a" : "span");
      label.textContent = person.name;
      if (person.customer_id) label.href = `#customer-${person.customer_id}`; // お客様の画面へ
      if (person.note) {
        const note = document.createElement("small");
        note.textContent = `　${person.note}`;
        label.append(note);
      }
      if (person.customer_id && person.notified === false && lesson.date >= today()) {
        const wait = document.createElement("small");
        wait.className = "wait";
        wait.textContent = "連絡待ち";
        label.append(wait);
      }
      const out = document.createElement("button");
      out.type = "button";
      if (!person.customer_id && person.name === "（名前未登録）") {
        // v0.17：仮の参加者に、本当のお名前を入れる
        out.textContent = "名前を入れる";
        out.addEventListener("click", () => openPerson(lesson, person));
      } else {
        // v0.17：消さずに「キャンセル」として記録を残す
        out.textContent = "参加を取り消す";
        out.addEventListener("click", () => {
          if (confirm(`${person.name} さんの ${dayLabel(lesson.date)} の参加を取り消しますか？\n（キャンセルとして記録が残り、席が1つ空きます）`)) {
            save(`participants?id=eq.${person.id}`, "PATCH", { status: "cancelled", cancelled_at: new Date().toISOString() });
          }
        });
      }
      line.append(label, out);
      names.append(line);
    }
    box.append(names);
    if (cancelled.length) {
      const gone = document.createElement("p");
      gone.className = "cancelled";
      gone.textContent = `キャンセル：${cancelled.map((person) => person.name).join("、")}`;
      box.append(gone);
    }

    // v0.14：参加者の追加は、ボタンを押してモーダルで入力する
    const full = mine.length >= lesson.capacity;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = full ? "満席です" : "＋ 参加者を追加";
    button.disabled = full;
    button.addEventListener("click", () => openPerson(lesson));
    const both = document.createElement("div");
    both.className = "row";
    both.append(button);
    if (unnamed || !full) both.append(namesButton(lesson, unnamed));
    box.append(both);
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
    if (confirm(`${dayLabel(lesson.date)} の予定を削除しますか？${extra}元に戻せません。`)) {
      if (editingId === lesson.id) stopEdit(); // 編集中の予定を消すなら編集もやめる
      save(`lessons?id=eq.${lesson.id}`, "DELETE");
    }
  });
  // v0.14：お客様のページに出すかどうか
  if ("is_public" in lesson && lesson.date >= today()) {
    const shown = lesson.is_public !== false;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.textContent = shown ? "ページに載せない" : "ページに載せる";
    toggle.addEventListener("click", () => {
      const text = shown
        ? `${dayLabel(lesson.date)} の予定を、お客様のページに載せないようにしますか？`
        : `${dayLabel(lesson.date)} の予定を、お客様のページに載せますか？`;
      if (confirm(text)) save(`lessons?id=eq.${lesson.id}`, "PATCH", { is_public: !shown });
    });
    row.append(toggle);
  }
  row.append(edit, remove);
  tools.append(row);
  return tools;
}

// ===== 表示用の小さな部品（v0.9） =====
// "11:30:00" → "11:30〜14:30"
function timeLabel(lesson) {
  return `${lesson.start.slice(0, 5)}〜${lesson.end.slice(0, 5)}`;
}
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
// v0.16：保存の前のチェック。止めるもの（エラー）と、確かめるもの（注意）に分ける
function checkLesson(data) {
  const errors = [];
  const warns = [];
  if (!data.theme.trim()) errors.push("テーマを入力してください");
  if (data.end <= data.start) errors.push("終了の時刻は、開始より後にしてください");
  if (!(data.capacity >= 1)) errors.push("定員は1名以上にしてください");
  if (!(data.fee >= 0)) errors.push("料金を入力してください");
  const others = lessonsNow.filter((lesson) => lesson.id !== editingId);
  // v0.21：日にちは複数のことがある
  const days = data.dates ?? [data.date];
  if (!days.length) errors.push("開催日を選んでください");
  if (new Set(days).size !== days.length) errors.push("同じ日にちが2回入っています");
  for (const day of days) {
    if (day < today()) warns.push(`${dayLabel(day)}は今日より前です`);
    if (others.some((lesson) => lesson.date === day)) warns.push(`${dayLabel(day)}にほかの予定があります`);
  }
  if (data.theme && !others.some((lesson) => lesson.theme === data.theme.trim())) {
    const near = others.find((lesson) => lesson.theme.replace(/\s/g, "") === data.theme.replace(/\s/g, ""));
    warns.push(near ? `「${near.theme}」と似たテーマ名です。表記をそろえると一覧でまとまります` : "新しいテーマとして登録されます");
  }
  // v0.28：料金を変えると、同じテーマのこれからの日程すべてに反映される
  const dated = lessonsNow.filter((lesson) => lesson.theme === data.theme && lesson.date >= today());
  if (dated.length && data.fee !== dated[0].themeFee) {
    const booked = dated.reduce((sum, lesson) => sum + lesson.booked, 0);
    warns.push(`料金が${dated[0].themeFee.toLocaleString()}円から${data.fee.toLocaleString()}円に変わります。これからの${dated.length}日すべてに反映されます`
      + (booked ? `（ご予約済みの${booked}名にもお知らせが必要です）` : ""));
  }
  if (data.capacity > 12) warns.push(`定員が${data.capacity}名です。数字を確かめてください`);
  if (data.fee === 0) warns.push("料金が0円です");
  if (data.fee > 30000) warns.push(`料金が${data.fee.toLocaleString()}円です。数字を確かめてください`);
  return { errors, warns };
}

add.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(add);
  const data = Object.fromEntries(form);
  data.dates = form.getAll("date").filter(Boolean); // v0.21：追加のときは複数の日にち
  data.theme = data.theme.trim();
  data.capacity = Number(data.capacity);
  data.fee = Number(data.fee);
  const { errors, warns } = checkLesson(data);
  if (errors.length) return say(errors.join("／"));
  if (warns.length && !confirm(`次の点を確かめてください。\n\n・${warns.join("\n・")}\n\nこのまま保存しますか？`)) return;
  addSubmit.disabled = true;
  let themeId;
  try {
    themeId = await themeIdFor(data.theme, data.description.trim(), (data.details ?? "").trim(), loadedTheme === data.theme, data.fee);
  } catch (error) {
    console.error(error);
    addSubmit.disabled = false;
    return say("テーマを保存できませんでした");
  }
  delete data.theme;
  delete data.description;
  delete data.details;
  delete data.fee; // 料金はテーマから写される（データベース側の決まり）
  data.theme_id = themeId;
  delete data.is_public;
  data.extra = add.elements.extra.checked; // v0.29：追加募集
  if (hasVisibility()) data.is_public = add.elements.is_public.checked;
  const dates = data.dates;
  delete data.dates;
  // 編集中なら、その1件を書き換える（PATCH）。そうでなければ、選んだ日にちの分だけ足す（POST）
  // 申込数（booked）は送らないので、編集しても申込数は変わらない
  const ok =
    editingId === null
      ? await save("lessons", "POST", dates.map((date) => ({ ...data, date })))
      : await save(`lessons?id=eq.${editingId}`, "PATCH", data);
  if (ok) stopEdit();
  addSubmit.disabled = false;
});

// v0.17：テーマ名からテーマを探し、なければ作る。説明が変わっていれば書き換える
// allowEmpty：今の説明・詳細が入力欄に出ていた場合だけ、空にする変更も受け付ける
async function themeIdFor(name, description, details = "", allowEmpty = false, fee = null) {
  const res = await api(`/rest/v1/themes?select=id,description,details,fee&name=eq.${encodeURIComponent(name)}`);
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const found = (await res.json())[0];
  if (found) {
    // 説明と詳細は、今と違うときだけ書き換える
    const change = {};
    if ((description || allowEmpty) && description !== found.description) change.description = description;
    if ((details || allowEmpty) && details !== found.details) change.details = details;
    if (fee !== null && fee !== found.fee) change.fee = fee;
    if (Object.keys(change).length) {
      const patch = await api(`/rest/v1/themes?id=eq.${found.id}`, {
        method: "PATCH",
        body: JSON.stringify(change),
      });
      if (!patch.ok) throw new Error(`${patch.status} ${await patch.text()}`);
    }
    return found.id;
  }
  const created = await api("/rest/v1/themes", { method: "POST", body: JSON.stringify({ name, description, details, ...(fee === null ? {} : { fee }) }) });
  if (!created.ok) throw new Error(`${created.status} ${await created.text()}`);
  return (await created.json())[0].id;
}

// v0.24：入力欄に「今の説明・詳細」を出しているテーマの名前。空にして保存してよいかの判断に使う
let loadedTheme = null;
function fillTheme(lesson) {
  add.elements.description.value = lesson.description ?? "";
  add.elements.details.value = lesson.details ?? "";
  add.elements.fee.value = lesson.themeFee;
  loadedTheme = lesson.theme;
}
// 追加のときに今あるテーマを選んだら、説明・詳細も出す（書きかけがあるときは上書きしない）
add.elements.theme.addEventListener("change", () => {
  const known = lessonsNow.find((lesson) => lesson.theme === add.elements.theme.value.trim());
  if (known) add.elements.fee.value = known.themeFee; // 料金はテーマで決まっている
  if (known && !add.elements.description.value.trim() && !add.elements.details.value.trim()) fillTheme(known);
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
  add.elements.is_public.checked = lesson.is_public !== false;
  add.elements.extra.checked = lesson.extra === true;
  fillTheme(lesson);
  addTitle.textContent = `予定を編集（${dayLabel(lesson.date)}）`;
  document.getElementById("extra-dates").replaceChildren();
  document.getElementById("add-date").hidden = true; // 編集は1日ずつ
  document.getElementById("same-time").hidden = true;
  addSubmit.textContent = "更新する";
  openDialog(addDialog);
  add.elements.theme.focus();
}

// フォームを「追加」用に戻す
function stopEdit() {
  editingId = null;
  loadedTheme = null;
  add.reset();
  document.getElementById("extra-dates").replaceChildren();
  document.getElementById("add-date").hidden = false;
  document.getElementById("same-time").hidden = false;
  add.elements.capacity.min = 1;
  addTitle.textContent = "予定を追加";
  addSubmit.textContent = "追加する";
  if (addDialog.open) addDialog.close();
}

addCancel.addEventListener("click", () => {
  if (canClose(addDialog)) stopEdit();
});

// ===== モーダル（v0.14） =====
// 表示・非表示の項目がDBにあるか（visibility.sql の実行前は false）
function hasVisibility() {
  return hasColumn("is_public");
}
function hasColumn(name) {
  return lessonsNow.length > 0 && name in lessonsNow[0];
}
function openDialog(dialog) {
  document.getElementById("public-row").hidden = !hasVisibility();
  document.getElementById("desc-row").hidden = !hasColumn("description");
  // 入力候補に、今あるテーマ名を出す（表記ゆれを防ぐ）
  const names = [...new Set(lessonsNow.map((lesson) => lesson.theme))];
  document.getElementById("theme-list").replaceChildren(...names.map((name) => new Option(name)));
  dialog.querySelector(".dialog-note").textContent = "";
  dialog.showModal();
  rememberForm(dialog);
}
// v0.24：書きかけのまま、外側・Escキー・「やめる」で閉じようとしたら確かめる
const formAtOpen = new WeakMap();
const formText = (dialog) => JSON.stringify([...new FormData(dialog.querySelector("form"))]);
function rememberForm(dialog) {
  formAtOpen.set(dialog, formText(dialog));
}
function canClose(dialog) {
  return formAtOpen.get(dialog) === formText(dialog) || confirm("書いた内容は保存されていません。閉じてもよいですか？");
}
function guardDialog(dialog, close = () => dialog.close()) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && canClose(dialog)) close();
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (canClose(dialog)) close();
  });
}
guardDialog(addDialog, () => stopEdit());
guardDialog(personDialog);
// Escキーや外側で閉じたときも、編集の状態を戻す
addDialog.addEventListener("close", () => {
  if (editingId !== null) stopEdit();
});

// v0.21：日にちの欄を増やす（追加のときだけ）
document.getElementById("add-date").addEventListener("click", () => {
  const row = document.createElement("p");
  row.className = "extra-date";
  const input = document.createElement("input");
  input.type = "date";
  input.name = "date";
  input.required = true;
  input.setAttribute("aria-label", "開催日（追加）");
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "×";
  remove.setAttribute("aria-label", "この日にちを消す");
  remove.addEventListener("click", () => row.remove());
  row.append(input, remove);
  document.getElementById("extra-dates").append(row);
  input.focus();
});

// v0.21：テーマのページから、同じテーマの日程を足す（テーマの内容と、時間・定員を引き継ぐ）
function openAddForTheme(lesson) {
  stopEdit();
  add.elements.theme.value = lesson.theme;
  fillTheme(lesson);
  add.elements.start.value = lesson.start.slice(0, 5);
  add.elements.end.value = lesson.end.slice(0, 5);
  add.elements.capacity.value = lesson.capacity;
  addTitle.textContent = `「${lesson.theme}」に日程を追加`;
  openDialog(addDialog);
  add.elements.date.focus();
}

document.getElementById("add-open").addEventListener("click", () => {
  stopEdit();
  openDialog(addDialog);
  add.elements.theme.focus();
});

function openPerson(lesson, placeholder = null) {
  personLessonId = lesson.id;
  fillingId = placeholder ? placeholder.id : null;
  personForm.reset();
  if (placeholder?.note) personForm.elements.note.value = placeholder.note;
  document.getElementById("person-title").textContent = placeholder
    ? `${dayLabel(lesson.date)} の参加者のお名前`
    : `${dayLabel(lesson.date)} の参加者を追加`;
  // 入力候補に、登録済みのお客様の名前を出す
  document.getElementById("customer-list").replaceChildren(...customersNow.map((customer) => new Option(customer.name)));
  openDialog(personDialog);
  personForm.elements.name.focus();
}
document.getElementById("person-cancel").addEventListener("click", () => {
  if (canClose(personDialog)) personDialog.close();
});
personForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = personForm.elements.name.value.trim();
  if (!name) return say("お名前を入力してください");
  const same = (peopleNow ?? []).some(
    (person) => person.lesson_id === personLessonId && person.name === name && name !== "（名前未登録）"
  );
  if (same && !confirm(`${name} さんは、この日の参加者にすでにいます。もう1人追加しますか？`)) return;
  if (customersNow.filter((customer) => sameName(customer.name, name)).length > 1) {
    say(`「${name}」さんがお客様一覧に複数います。いちばん上の方と結びつけます`);
  }
  const button = personForm.querySelector("button:not([type])");
  button.disabled = true;
  let customerId = null;
  try {
    customerId = await customerIdFor(name);
  } catch (error) {
    console.error(error);
    button.disabled = false;
    return say("お客様を登録できませんでした");
  }
  const note = personForm.elements.note.value.trim();
  // 管理者が自分で入れる参加者は、連絡が済んでいるものとして登録する
  const ok = fillingId
    ? await save(`participants?id=eq.${fillingId}`, "PATCH", { name, note, customer_id: customerId })
    : await save("participants", "POST", { lesson_id: personLessonId, name, note, customer_id: customerId, notified: true });
  button.disabled = false;
  if (ok) personDialog.close();
});

// ===== お名前のまとめ入力（v0.24） =====
const namesDialog = document.getElementById("names-dialog");
const namesForm = document.getElementById("names-form");
let namesLesson = null;
const typedNames = () => namesForm.elements.names.value.split("\n").map((name) => name.trim()).filter(Boolean);
function namesRoom(lesson) {
  const mine = (peopleNow ?? []).filter((person) => person.lesson_id === lesson.id && person.status === "confirmed");
  return { mine, room: mine.filter(isUnnamed).length + Math.max(0, lesson.capacity - mine.length) };
}
function drawNamesRoom() {
  const { room } = namesRoom(namesLesson);
  document.getElementById("names-room").textContent = `あと${room}名まで入れられます（いま${typedNames().length}名）`;
}
function openNames(lesson) {
  namesLesson = lesson;
  namesForm.reset();
  document.getElementById("names-title").textContent = `${dayLabel(lesson.date)} のお名前`;
  const { mine } = namesRoom(lesson);
  const known = customersNow.filter((customer) => !mine.some((person) => person.customer_id === customer.id));
  document.getElementById("names-known").hidden = !known.length;
  document.getElementById("names-chips").replaceChildren(...known.map((customer) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = customer.name;
    chip.addEventListener("click", () => {
      if (typedNames().some((name) => sameName(name, customer.name))) return;
      namesForm.elements.names.value = [...typedNames(), customer.name].join("\n") + "\n";
      drawNamesRoom();
    });
    return chip;
  }));
  drawNamesRoom();
  openDialog(namesDialog);
  namesForm.elements.names.focus();
}
namesForm.elements.names.addEventListener("input", drawNamesRoom);
guardDialog(namesDialog);
document.getElementById("names-cancel").addEventListener("click", () => {
  if (canClose(namesDialog)) namesDialog.close();
});
namesForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const names = typedNames();
  const { room } = namesRoom(namesLesson);
  if (!names.length) return say("お名前を入れてください");
  if (names.length > room) return say(`あと${room}名までです。${names.length - room}名減らしてください`);
  const button = namesForm.querySelector("button:not([type])");
  button.disabled = true;
  try {
    const res = await api("/rest/v1/rpc/register_names", { method: "POST", body: JSON.stringify({ lid: namesLesson.id, names }) });
    if (res.ok) {
      namesDialog.close();
      say(`${names.length}名を登録しました`);
      await showLessons();
    } else {
      const error = await res.json().catch(() => ({}));
      say(error.code === "P0001" ? error.message : "登録できませんでした。もう一度お試しください");
    }
  } catch (error) {
    console.error(error);
    say("通信に失敗しました。もう一度お試しください");
  }
  button.disabled = false;
});

// ===== ご案内の編集（v0.24） =====
const guideDialog = document.getElementById("guide-dialog");
const guideForm = document.getElementById("guide-form");
document.getElementById("guide-open").addEventListener("click", async () => {
  try {
    const res = await api("/rest/v1/guide?select=flow,items,access");
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const guide = (await res.json())[0];
    if (!guide) throw new Error("ご案内を読めません");
    for (const key of ["flow", "items", "access"]) guideForm.elements[key].value = guide[key];
    openDialog(guideDialog);
  } catch (error) {
    console.error(error);
    say("ご案内を読み込めませんでした。もう一度お試しください");
  }
});
guardDialog(guideDialog);
document.getElementById("guide-cancel").addEventListener("click", () => {
  if (canClose(guideDialog)) guideDialog.close();
});
guideForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = guideForm.querySelector("button:not([type])");
  button.disabled = true;
  const body = { updated_at: new Date().toISOString() };
  for (const key of ["flow", "items", "access"]) body[key] = guideForm.elements[key].value.trim();
  if (await save("guide?id=eq.1", "PATCH", body)) guideDialog.close();
  button.disabled = false;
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

// v0.21：選んだ写真を先に見せて、「追加する」を押したら登録する
const photoDialog = document.getElementById("photo-dialog");
let photoPicked = [];
let photoDates = null;
function previewPhotos(files, dates) {
  photoDates = dates;
  photoPicked = files.filter((file) => file.type.startsWith("image/"));
  if (!photoPicked.length) return say("写真のファイルを選んでください");
  drawPhotoPreview();
  photoDialog.showModal();
}
function drawPhotoPreview() {
  const box = document.getElementById("photo-preview");
  box.querySelectorAll("img").forEach((image) => URL.revokeObjectURL(image.src));
  box.replaceChildren(...photoPicked.map((file, index) => {
    const item = document.createElement("div");
    item.className = "thumb";
    const image = document.createElement("img");
    image.src = URL.createObjectURL(file);
    image.alt = `${index + 1}枚目`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "thumb-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `${index + 1}枚目を外す`);
    remove.addEventListener("click", () => {
      photoPicked.splice(index, 1);
      if (!photoPicked.length) return photoDialog.close();
      drawPhotoPreview();
    });
    item.append(image, remove);
    return item;
  }));
  document.getElementById("photo-title").textContent = `この写真を追加しますか？（${photoPicked.length}枚）`;
  document.getElementById("photo-ok").textContent = `${photoPicked.length}枚を追加する`;
}
document.getElementById("photo-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const files = photoPicked;
  photoPicked = [];
  photoDialog.close();
  uploadPhotos(files, photoDates);
});
document.getElementById("photo-cancel").addEventListener("click", () => photoDialog.close());
photoDialog.addEventListener("click", (event) => {
  if (event.target === photoDialog) photoDialog.close();
});
photoDialog.addEventListener("close", () => {
  document.getElementById("photo-preview").querySelectorAll("img").forEach((image) => URL.revokeObjectURL(image.src));
});

// v0.19：選んだ写真を1枚ずつ縮めて置き場所に送り、テーマの写真として登録する
async function uploadPhotos(files, dates) {
  lockButtons();
  const start = Math.max(0, ...(dates[0].photos ?? []).map((photo) => photo.sort_order ?? 0)) + 1;
  const rows = [];
  try {
    for (const [index, file] of files.entries()) {
      say(`写真を送っています…（${index + 1}/${files.length}）`);
      const blob = await shrink(file);
      const name = `${Date.now()}-${index}.jpg`; // 毎回ちがう名前にして、古い写真を上書きしない
      const res = await api(`/storage/v1/object/${PHOTO_BUCKET}/${name}`, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: blob,
      });
      if (res.status === 401) return signOut("時間が経ったので、もう一度ログインしてください");
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
      rows.push({
        theme_id: dates[0].theme_id,
        url: `${SUPABASE_URL}/storage/v1/object/public/${PHOTO_BUCKET}/${name}`,
        sort_order: start + index,
      });
    }
  } catch (error) {
    console.error(error);
    say(rows.length ? `${rows.length}枚まで送れました。残りは送れませんでした` : "写真を送れませんでした");
  }
  if (rows.length) await save("theme_photos", "POST", rows);
  else await showLessons();
}

// ===== 売上見込み（v0.7）とCSV（v0.10） =====
// v0.17.1：管理画面には入口のボタンだけ。「#sales」で月の一覧、「#sales-2027-02」でその月の明細
function salesMonths(lessons) {
  const months = new Map();
  for (const lesson of [...lessons].sort((a, b) => a.date.localeCompare(b.date))) {
    const key = lesson.date.slice(0, 7); // "2027-02-13" → "2027-02"
    if (!months.has(key)) months.set(key, { people: 0, yen: 0, lessons: [] });
    const month = months.get(key);
    month.people += lesson.booked;
    month.yen += lesson.fee * lesson.booked;
    month.lessons.push(lesson);
  }
  return months;
}

function monthName(key) {
  const [year, month] = key.split("-");
  return `${year}年${Number(month)}月`;
}

function showSales(lessons) {
  const months = salesMonths(lessons);
  const thisMonth = today().slice(0, 7);
  let hash = "";
  try {
    hash = decodeURIComponent(location.hash.slice(1));
  } catch {}
  const pick = hash.match(/^sales-(\d{4}-\d{2})$/)?.[1];

  // 管理画面の入口：今月と来月の見込みだけを添える
  const open = document.createElement("a");
  open.className = "sales-open";
  open.href = "#sales";
  const label = document.createElement("span");
  label.textContent = "売上見込み";
  const now = months.get(thisMonth);
  const small = document.createElement("small");
  small.textContent = now ? `今月 ${now.yen.toLocaleString()}円（${now.people}名）` : "今月の予定はありません";
  label.append(small);
  open.append(label);

  const view = document.createElement("div");
  view.className = "sales-view";
  if (pick && months.has(pick)) {
    // その月の明細
    const month = months.get(pick);
    const back = document.createElement("a");
    back.className = "back-list";
    back.href = "#sales";
    back.textContent = "← 月の一覧へ";
    const title = document.createElement("h2");
    title.textContent = `${monthName(pick)}の売上見込み`;
    const total = document.createElement("p");
    total.className = "sales-total";
    total.innerHTML = "";
    total.append(`申込 ${month.people}名・`, Object.assign(document.createElement("strong"), { textContent: `${month.yen.toLocaleString()}円` }));
    const list = document.createElement("ul");
    list.className = "sales-detail";
    for (const lesson of month.lessons) {
      const row = document.createElement("li");
      const name = document.createElement("a");
      name.href = "#" + encodeURIComponent(lesson.theme);
      name.append(dayLabel(lesson.date), document.createElement("br"), lesson.theme);
      const nums = document.createElement("span");
      nums.className = "nums";
      nums.textContent = `${lesson.booked}/${lesson.capacity}名 × ${lesson.fee.toLocaleString()}円`;
      const yen = document.createElement("strong");
      yen.textContent = `${(lesson.booked * lesson.fee).toLocaleString()}円`;
      row.append(name, nums, yen);
      list.append(row);
    }
    const csv = document.createElement("button");
    csv.type = "button";
    csv.textContent = `${monthName(pick)}の表を保存（Excel用）`;
    csv.addEventListener("click", () => downloadCsv(month.lessons, pick));
    view.append(back, title, total, list, csv);
  } else {
    // 月の一覧（押すと明細へ）
    const title = document.createElement("h2");
    title.textContent = "月ごとの売上見込み";
    const note = document.createElement("p");
    note.className = "hint";
    note.textContent = "申込数 × 料金で計算しています。月を押すと、レッスンごとの明細が見られます。";
    const list = document.createElement("ul");
    list.className = "sales-months";
    for (const [key, month] of months) {
      const row = document.createElement("li");
      const link = document.createElement("a");
      link.href = `#sales-${key}`;
      const name = document.createElement("span");
      name.textContent = monthName(key);
      if (key < thisMonth) name.append(Object.assign(document.createElement("small"), { textContent: "終了" }));
      if (key === thisMonth) name.append(Object.assign(document.createElement("small"), { className: "now", textContent: "今月" }));
      const people = document.createElement("span");
      people.className = "nums";
      people.textContent = `${month.lessons.length}回・${month.people}名`;
      const yen = document.createElement("strong");
      yen.textContent = `${month.yen.toLocaleString()}円`;
      link.append(name, people, yen);
      row.append(link);
      list.append(row);
    }
    const csv = document.createElement("button");
    csv.type = "button";
    csv.textContent = "すべての月の表を保存（Excel用）";
    csv.addEventListener("click", () => downloadCsv(lessons));
    view.append(title, note, list, csv);
  }
  sales.replaceChildren(open, view);
}
addEventListener("hashchange", () => {
  if (accessToken && loaded) showSales(lessonsNow);
});

// 売上見込みをCSV（Excelで開ける表）にして、ファイルとして渡す
function downloadCsv(lessons, label = today()) {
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
  link.download = `tea-lesson-sales-${label}.csv`;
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
      const seats = left <= 0 ? "🈵" : lesson.extra ? `追加募集・残席${left}名` : "募集中";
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

// ===== やること（v0.14、v0.17で作り直し）：データから自動で作る =====
function daysUntil(text) {
  const [y, m, d] = text.split("-").map(Number);
  const now = new Date();
  return Math.round((new Date(y, m - 1, d) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}

// 先月の "2026-11" と "11月"
function lastMonth() {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: `${d.getMonth() + 1}月` };
}

const TODO_GROUPS = {
  request: { title: "お申し込み", level: 0 },
  cancel: { title: "キャンセルの連絡", level: 0 },
  mypage: { title: "マイページの登録", level: 0 },
  notify: { title: "確定の連絡", level: 0 },
  prep: { title: "もうすぐのレッスン", level: 1 },
  hidden: { title: "ページに載せていない予定", level: 1 },
  report: { title: "月はじめの確認", level: 1 },
  invite: { title: "残席の案内", level: 2 },
  photo: { title: "写真がまだないテーマ", level: 3 },
};

let todoRound = 0;

// v0.18：下のタブに件数を出す（0なら消す）
function setBadge(name, count) {
  const badge = document.getElementById(`tab-${name}-count`);
  if (badge) badge.textContent = count ? String(count) : "";
}
async function showTodo(coming) {
  const round = ++todoRound;
  const tasks = []; // { group, text, sub, href, action: { label, run } }

  // v0.19：2人で共有している「済んだ」記録（表がまだ無ければ空）
  let done = [];
  try {
    const res = await api("/rest/v1/todo_done?select=kind,target,done_at&order=done_at.desc&limit=300");
    if (res.ok) done = await res.json();
  } catch (error) {
    console.error(error);
  }
  const doneAt = (kind, target) => done.find((row) => row.kind === kind && row.target === String(target))?.done_at;
  const markDone = (kind, target) => save("todo_done", "POST", { kind, target: String(target) });

  // 1. 参加希望（人の数で数える）
  try {
    const res = await api("/rest/v1/reservations?select=*");
    if (res.ok) {
      const count = new Set((await res.json()).map((row) => row.request_id ?? row.id)).size;
      if (count) tasks.push({ group: "request", text: `${count}件のお申し込み`, sub: "内容を確かめて、LINEで返事をしましょう", href: "#requests" });
    }
  } catch (error) {
    console.error(error);
  }

  // 1b. キャンセルの連絡（v0.22）
  try {
    const res = await api("/rest/v1/cancel_requests?select=id");
    if (res.ok) {
      const count = (await res.json()).length;
      if (count) tasks.push({ group: "cancel", text: `${count}件のキャンセルの連絡`, sub: "確かめて、LINEで返事をしましょう", href: "#requests" });
    }
  } catch (error) {
    console.error(error);
  }

  // 1c. マイページの登録（v0.25）
  try {
    const res = await api("/rest/v1/my_devices?select=id&customer_id=is.null&wants_page=is.true");
    if (res.ok) {
      const count = (await res.json()).length;
      if (count) tasks.push({ group: "mypage", text: `${count}件の登録`, sub: "ご本人かどうかを確かめましょう", href: "#requests" });
    }
  } catch (error) {
    console.error(error);
  }

  // 2. 確定の連絡がまだのお客様
  for (const person of peopleNow ?? []) {
    const lesson = coming.find((item) => item.id === person.lesson_id);
    if (!lesson || person.status !== "confirmed" || person.notified !== false || !person.customer_id) continue;
    tasks.push({
      group: "notify",
      text: `${person.name} さん`,
      sub: `${dayLabel(lesson.date)} ${lesson.theme}`,
      href: `#customer-${person.customer_id}`,
      action: { label: "連絡した", run: () => save(`participants?id=eq.${person.id}`, "PATCH", { notified: true }) },
    });
  }

  // 3. 近いレッスン、非表示のまま、残席の案内
  for (const lesson of coming) {
    const days = daysUntil(lesson.date);
    const left = lesson.capacity - lesson.booked;
    const when = dayLabel(lesson.date);
    const href = "#" + encodeURIComponent(lesson.theme);
    if (lesson.is_public === false) {
      tasks.push({ group: "hidden", text: lesson.theme, sub: `${when}・公開する準備はできていますか`, href });
    } else if (days <= 7) {
      // リマインドを送ったら、その回は出さない
      if (!doneAt("remind", lesson.id)) {
        tasks.push({
          group: "prep", text: lesson.theme, sub: `${when}（あと${days}日）・参加${lesson.booked}名：準備と、参加者への連絡`, href,
          action: { label: "連絡した", run: () => markDone("remind", lesson.id) },
        });
      }
    } else if (days <= 21 && left > 0) {
      // 案内を送ったら、7日間は出さない（まだ空いていれば、また知らせる）
      const sent = doneAt("invite", lesson.id);
      if (!sent || Date.now() - new Date(sent).getTime() > 7 * 86400000) {
        tasks.push({
          group: "invite", text: lesson.theme, sub: `${when}・残席${left}名：LINEで案内を送りましょう`, href,
          action: { label: "案内した", run: () => markDone("invite", lesson.id) },
        });
      }
    }
  }

  // 4. 月はじめ（1〜10日）：先月の売上の確認とCSVの保存（済んだかはこの端末に覚える）
  const month = lastMonth();
  const reported = !!doneAt("report", month.key); // v0.19：2人で共有
  const lastMonthLessons = lessonsNow.filter((lesson) => lesson.date.startsWith(month.key));
  if (new Date().getDate() <= 10 && !reported && lastMonthLessons.length) {
    tasks.push({
      group: "report",
      text: `先月（${month.label}）の売上`,
      sub: "金額を確かめて、表を保存しましょう",
      action: {
        label: "表を保存",
        run: () => {
          downloadCsv(lastMonthLessons, month.key);
          markDone("report", month.key);
        },
      },
    });
  }

  // 5. 写真がないテーマ
  for (const [theme, dates] of byTheme(coming)) {
    if (!dates.some((lesson) => lesson.photos?.length)) {
      tasks.push({ group: "photo", text: theme, sub: "テーマの画面の「写真を選ぶ」から登録", href: "#" + encodeURIComponent(theme) });
    }
  }
  if (round !== todoRound || !accessToken) return;
  setBadge("todo", tasks.length);

  // 管理画面には件数のボタンだけ。押すと「やること」の画面に移る
  const open = document.createElement("a");
  open.className = "todo-open" + (tasks.some((task) => TODO_GROUPS[task.group].level === 0) ? " urgent" : "");
  open.href = "#todo";
  open.textContent = tasks.length ? `やること ${tasks.length}件` : "やることはありません";
  const title = document.createElement("h2");
  title.className = "todo-title";
  title.textContent = `やること ${tasks.length}件`;
  // 種類ごとに、見出しと件数をつけてまとめる
  const items = [];
  for (const [key, group] of Object.entries(TODO_GROUPS)) {
    const mine = tasks.filter((task) => task.group === key);
    if (!mine.length) continue;
    const box = document.createElement("section");
    box.className = `task-group level${group.level}`;
    const head = document.createElement("h3");
    head.textContent = group.title;
    const count = document.createElement("span");
    count.className = "count";
    count.textContent = mine.length;
    head.append(count);
    const rows = document.createElement("ul");
    for (const task of mine) {
      const row = document.createElement("li");
      const main = document.createElement(task.href ? "a" : "div");
      main.className = "task-row";
      if (task.href) main.href = task.href;
      const text = document.createElement("span");
      text.className = "task-text";
      text.textContent = task.text;
      if (task.sub) text.append(Object.assign(document.createElement("small"), { textContent: task.sub }));
      main.append(text);
      row.append(main);
      if (task.action) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = task.action.label;
        button.addEventListener("click", () => {
          if (!confirm(`「${task.text}」を済みにしますか？`)) return;
          button.disabled = true;
          task.action.run();
        });
        row.append(button);
      }
      rows.append(row);
    }
    box.append(head, rows);
    items.push(box);
  }
  if (!items.length) {
    const none = document.createElement("p");
    none.className = "task none";
    none.textContent = "今やることはありません";
    items.push(none);
  }
  // v0.19：最近済ませたこと（2人で共有。新しい順に5件）
  if (done.length) {
    const recent = document.createElement("section");
    recent.className = "task-recent";
    const head = document.createElement("h3");
    head.textContent = "最近済ませたこと";
    const rows = document.createElement("ul");
    const kinds = { invite: "残席の案内", remind: "参加者への連絡", report: "売上の確認" };
    for (const row of done.slice(0, 5)) {
      const lesson = lessonsNow.find((item) => String(item.id) === row.target);
      const what = row.kind === "report" ? monthName(row.target) : lesson ? `${dayLabel(lesson.date)} ${lesson.theme}` : "";
      const when = new Date(row.done_at).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" });
      const li = document.createElement("li");
      li.textContent = `${when}　${kinds[row.kind]}：${what}`;
      rows.append(li);
    }
    recent.append(head, rows);
    items.push(recent);
  }
  const list = document.createElement("div");
  list.className = "task-list";
  list.append(title, ...items);
  todo.replaceChildren(open, list);
}
