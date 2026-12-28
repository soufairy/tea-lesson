// 画面の切り替え（v0.12〜、v0.18で作り直し）
// お客様向け（index.html）：「#」テーマの一覧 →「#テーマ名」テーマのページ、「#archive」これまでのレッスン
// 管理画面（admin.html）：「#todo」やること、「#requests」申し込み、「#lessons」予定、
//   「#テーマ名」テーマのページ、「#customers」お客様、「#sales」売上
// 選んだ画面の名前を body の data-view に入れ、表示の切り替えは style.css が受け持つ
const lessonList = document.getElementById("list");
const isAdminPage = document.body.classList.contains("admin");
const menu = document.createElement("nav");
menu.className = "theme-menu";
const back = document.createElement("a");
back.className = "back";
lessonList.before(menu, back);

const TITLES = { todo: "やること", requests: "申し込み", lessons: "予定", theme: "予定", customers: "お客様", sales: "売上" };

function showPage() {
  const items = [...lessonList.querySelectorAll(":scope > .lesson")];
  const name = (item) => item.querySelector(".title")?.textContent.trim() ?? "";
  let wanted = "";
  try {
    wanted = decodeURIComponent(location.hash.slice(1));
  } catch {}
  const found = items.some((item) => name(item) === wanted);

  let view;
  if (found) view = "theme";
  else if (!isAdminPage) view = wanted === "archive" || wanted === "guide" ? wanted : "menu";
  else if (wanted === "requests") view = "requests";
  else if (wanted === "lessons") view = "lessons";
  else if (/^customers?(-\d+)?$/.test(wanted)) view = "customers";
  else if (/^sales(-\d{4}-\d{2})?$/.test(wanted)) view = "sales";
  else view = "todo";
  document.body.dataset.view = view;

  // テーマの一覧（カードに候補日を小さく添える）
  menu.replaceChildren(...items.map((item) => {
    const card = document.createElement("a");
    card.className = "card";
    card.href = "#" + encodeURIComponent(name(item));
    const img = item.querySelector(".photo img");
    if (img) {
      const thumb = document.createElement("img");
      thumb.src = img.src;
      thumb.alt = "";
      card.append(thumb);
    }
    const text = document.createElement("span");
    text.className = "card-text";
    const label = document.createElement("span");
    label.textContent = name(item);
    // v0.18.1：候補日ごとに「残席◯／満席」を小さな札で。カードの右上に受付の状況
    const rows = [...item.querySelectorAll(".dates > li")].map((row) => {
      const m = row.querySelector(".day")?.textContent.match(/(\d+)月(\d+)日（(.)）/);
      const seats = row.querySelector(".seats");
      const left = Number(seats?.textContent.match(/\d+/)?.[0] ?? 0);
      const full = !!seats?.classList.contains("full");
      // v0.29：お客様のページでは、一斉募集（open）か追加募集（extra）かの印が付いている
      const kind = ["open", "extra"].find((name) => seats?.classList.contains(name));
      return m ? { day: `${m[1]}/${m[2]}(${m[3]})`, full, left, kind } : null;
    }).filter(Boolean);
    const mini = document.createElement("span");
    mini.className = "mini";
    for (const row of rows.slice(0, 4)) {
      const chip = document.createElement("span");
      chip.className = row.full ? "mini-day full" : row.kind === "extra" || (!row.kind && row.left <= 2) ? "mini-day few" : "mini-day";
      chip.textContent = row.full ? `${row.day} 満席` : row.kind === "open" ? row.day : `${row.day} 残${row.left}`;
      mini.append(chip);
    }
    if (rows.length > 4) mini.append(Object.assign(document.createElement("span"), { className: "mini-more", textContent: `ほか${rows.length - 4}日` }));
    const open = rows.some((row) => !row.full);
    const state = document.createElement("span");
    state.className = !open ? "state full" : rows.some((row) => !row.full && row.left <= 2) ? "state few" : "state open";
    state.textContent = !open ? "満席" : state.className.includes("few") ? "残りわずか" : "受付中";
    if (rows.some((row) => row.kind)) {
      const general = rows.some((row) => row.kind === "open");
      state.className = general ? "state open" : "state few";
      state.textContent = general ? "募集中" : "追加募集";
    }
    label.append(state);
    // v0.19.1：料金と時間（日程によって違うときは「〜」）
    const fees = [...new Set([...item.querySelectorAll(".meta, .each")]
      .flatMap((node) => [...node.textContent.matchAll(/([\d,]+)円/g)].map((m) => Number(m[1].replace(/,/g, "")))))];
    const times = [...new Set([...item.querySelectorAll(".meta, .each")]
      .flatMap((node) => node.textContent.match(/\d{1,2}:\d{2}〜\d{1,2}:\d{2}/g) ?? []))];
    const price = document.createElement("span");
    price.className = "price";
    if (fees.length) {
      const fee = document.createElement("strong");
      fee.textContent = `${Math.min(...fees).toLocaleString()}円${fees.length > 1 ? "〜" : ""}`;
      price.append(fee);
    }
    if (times.length === 1) price.append(`　${times[0]}`);
    text.append(label, price, mini);
    card.append(text);
    return card;
  }));

  const listView = view === "menu" || view === "lessons";
  menu.hidden = !listView;
  // v0.26：お客様向けの一覧に、残席がいつの数かを添える
  const seatsBox = document.getElementById("seats-note");
  if (seatsBox) {
    seatsBox.hidden = !listView || !document.querySelector("#list .seats.open, #list .seats.extra"); // 全部満席なら出さない
    if (items.length && !seatsBox.firstChild) seatsBox.append(seatsNote(!!document.querySelector("#list .seats.extra")));
  }
  back.hidden = view !== "theme" && view !== "archive";
  back.href = isAdminPage ? "#lessons" : "#";
  back.textContent = isAdminPage ? "← 予定の一覧へ" : "← レッスンの一覧へ";
  // 読み込み中などの文章は、一覧の画面ではそのまま見せる
  lessonList.hidden = view !== "theme" && !(listView && items.length === 0);
  for (const item of items) item.hidden = name(item) !== wanted;

  // 管理画面：いまの画面のタブを目立たせ、ヘッダーに画面の名前を出す
  for (const tab of document.querySelectorAll(".tabs a")) {
    const on = tab.dataset.view === (view === "theme" ? "lessons" : view);
    tab.classList.toggle("active", on);
    if (on) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  // お客様向け：いまのタブを目立たせる
  for (const tab of document.querySelectorAll(".site-tabs a")) {
    const on = tab.dataset.tab === (view === "guide" ? "guide" : "lessons");
    tab.classList.toggle("active", on);
    if (on) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  const title = document.getElementById("screen-title");
  if (title) title.textContent = TITLES[view] ?? "";
}

addEventListener("hashchange", () => {
  showPage();
  scrollTo(0, 0);
});
// 一覧が作り直されたら、表示もやり直す
new MutationObserver(showPage).observe(lessonList, { childList: true });
showPage();
