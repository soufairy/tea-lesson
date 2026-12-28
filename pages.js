// v0.12：テーマを選ぶ画面と、テーマごとの画面を切り替える
// script.js が作る .lesson と .title を利用する（script.js は変更しない）
const lessonList = document.getElementById("list");
const menu = document.createElement("nav");
const back = document.createElement("a");
back.href = "#";
back.className = "back";
back.textContent = "← テーマの一覧へ";
lessonList.before(menu, back);

// 見た目は style.css にまとめた（v0.14）

function showPage() {
  const items = [...lessonList.querySelectorAll(".lesson")];
  const name = (item) => item.querySelector(".title")?.textContent.trim() ?? "";
  let wanted = "";
  try { wanted = decodeURIComponent(location.hash.slice(1)); } catch {}
  const found = items.some((item) => name(item) === wanted);
  // v0.16：「#todo」はやることの画面。v0.17：「#customers」「#customer-番号」はお客様の画面
  const view = wanted === "todo" ? "todo"
    : /^customers?(-\d+)?$/.test(wanted) ? "customers"
    : /^sales(-\d{4}-\d{2})?$/.test(wanted) ? "sales" : "";
  const todoView = view !== ""; // 下の処理では「特別な画面」として同じに扱う
  document.body.classList.toggle("view-todo", view === "todo");
  document.body.classList.toggle("view-customers", view === "customers");
  document.body.classList.toggle("view-sales", view === "sales");
  document.body.classList.toggle("view-theme", found); // テーマの画面では、管理の欄を隠す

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
    // v0.16：候補日を小さく（例：1/18(月)・2/8(月) 満席）
    const days = [...item.querySelectorAll(".dates > li")].map((row) => {
      const m = row.querySelector(".day")?.textContent.match(/(\d+)月(\d+)日（(.)）/);
      const full = row.querySelector(".seats.full");
      return m ? `${m[1]}/${m[2]}(${m[3]})${full ? " 満席" : ""}` : "";
    }).filter(Boolean);
    const mini = document.createElement("small");
    mini.className = "mini";
    mini.textContent = days.length > 4 ? `${days.slice(0, 4).join("・")} ほか` : days.join("・");
    text.append(label, mini);
    card.append(text);
    return card;
  }));

  menu.hidden = found || todoView;
  back.hidden = !found && !todoView;
  back.textContent = todoView ? "← 管理画面へ" : "← テーマの一覧へ";
  // 戻るリンクは、いま見ている画面の上に置く
  const todoBox = document.getElementById({ customers: "customers", sales: "sales" }[view] ?? "todo");
  if (todoView && todoBox) todoBox.before(back);
  else if (back.nextElementSibling !== lessonList) lessonList.before(back);
  // 読み込み中などの文章は、そのまま見せる
  lessonList.hidden = todoView || (!found && items.length > 0);
  for (const item of items) item.hidden = name(item) !== wanted;
}

addEventListener("hashchange", () => { showPage(); scrollTo(0, 0); });
// 一覧が作り直されたら、表示もやり直す
new MutationObserver(showPage).observe(lessonList, { childList: true, subtree: true });
showPage();
