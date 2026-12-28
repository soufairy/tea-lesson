// v0.12：テーマを選ぶ画面と、テーマごとの画面を切り替える
// script.js が作る .lesson と .title を利用する（script.js は変更しない）
const lessonList = document.getElementById("list");
const menu = document.createElement("nav");
const back = document.createElement("a");
back.href = "#";
back.textContent = "← テーマの一覧へ";
lessonList.before(menu, back);

const style = document.createElement("style");
style.textContent = `
nav .card{display:flex;align-items:center;gap:14px;padding:14px 0;border-bottom:1px solid var(--mist);color:var(--cobalt);font-family:var(--mincho);font-size:1.25rem;text-decoration:none}
nav .card::after{content:"›";margin-left:auto}
nav img{width:72px;height:96px;object-fit:cover}`;
document.head.append(style);

function showPage() {
  const items = [...lessonList.querySelectorAll(".lesson")];
  const name = (item) => item.querySelector(".title")?.textContent.trim() ?? "";
  let wanted = "";
  try { wanted = decodeURIComponent(location.hash.slice(1)); } catch {}
  const found = items.some((item) => name(item) === wanted);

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
    card.append(name(item));
    return card;
  }));

  menu.hidden = found;
  back.hidden = !found;
  // 読み込み中などの文章は、そのまま見せる
  lessonList.hidden = !found && items.length > 0;
  for (const item of items) item.hidden = name(item) !== wanted;
}

addEventListener("hashchange", () => { showPage(); scrollTo(0, 0); });
// 一覧が作り直されたら、表示もやり直す
new MutationObserver(showPage).observe(lessonList, { childList: true, subtree: true });
showPage();
