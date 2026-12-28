// v0.18：お客様向けのページ（index.html）だけで使う、軽い表示用のプログラム
// 管理の機能は admin.html（script.js）に分けた
const SUPABASE_URL = "https://rvrlmehifqgyafqtsduq.supabase.co";
const SUPABASE_KEY = "sb_publishable_sUZvDJCEqzlZv1v33sBxmQ_ZFwBzXIC"; // 公開してよい鍵
const list = document.getElementById("list");

function today() {
  return new Date().toLocaleDateString("sv-SE");
}

// "2027-02-13" → "2月13日（土）"
function dayLabel(text) {
  const [year, month, day] = text.split("-").map(Number);
  return `${month}月${day}日（${"日月火水木金土"[new Date(year, month - 1, day).getDay()]}）`;
}

// "11:30:00" → "11:30〜14:30　7,700円"
function timeAndFee(lesson) {
  return `${lesson.start.slice(0, 5)}〜${lesson.end.slice(0, 5)}　${lesson.fee.toLocaleString()}円`;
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

function el(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

// 写真がまだ無いときに出す絵（ティーカップ）
const CUP = `<svg viewBox="0 0 96 96" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 40h46v12a23 23 0 0 1-46 0z"/><path d="M66 44h6a8 8 0 0 1 0 16h-8"/><path d="M14 80h58"/><path d="M36 28c-4-5 4-7 0-12M50 28c-4-5 4-7 0-12"/></svg>`;

// テーマ1つ分（写真、テーマ名、説明、候補日、参加希望のボタン）
function themeCard(theme, dates) {
  const item = el("li", "lesson");
  const info = dates[0];

  const stage = el("div", "stage");
  let photo = el("div", "photo");
  if (info.photos.length) {
    photo = makeCarousel(info.photos, `${theme}の写真`); // 2枚以上なら自動で切り替わる
  } else {
    const blank = el("div", "no-photo");
    blank.innerHTML = CUP; // 自分で書いた決まった絵だけ。届いた文字は innerHTML に入れない
    blank.append("写真は準備中です");
    photo.append(blank);
  }
  stage.append(photo, el("h2", "title", theme));

  const same = dates.every((lesson) => timeAndFee(lesson) === timeAndFee(info));
  item.append(stage, el("p", "meta", monthLabel(dates) + (same ? `　${timeAndFee(info)}` : "")));
  if (info.description) item.append(el("p", "desc", info.description));
  if (info.details) {
    const more = el("div", "details");
    more.append(el("h3", "", "レッスンの詳細"), el("p", "", info.details));
    item.append(more);
  }

  const days = el("ul", "dates");
  for (const lesson of dates) {
    const row = el("li");
    const left = lesson.capacity - lesson.booked;
    row.append(
      el("span", "day", dayLabel(lesson.date)),
      el("span", left <= 0 ? "seats full" : left <= 2 ? "seats few" : "seats", left <= 0 ? "満席" : `残席${left}名`)
    );
    if (!same) row.append(el("span", "each", timeAndFee(lesson)));
    days.append(row);
  }
  item.append(days);

  const open = dates.some((lesson) => lesson.booked < lesson.capacity);
  const join = el(open ? "a" : "p", open ? "apply" : "apply closed", open ? "このレッスンに参加を希望する" : "すべての日程が満席です");
  if (open) join.href = `reserve.html?theme=${encodeURIComponent(theme)}`;
  item.append(join);
  // v0.22：キャンセルのご連絡（2週間前まで。それ以降はLINEで直接）
  const cancel = el("a", "cancel-link", "キャンセルのご連絡はこちら");
  cancel.href = `cancel.html?theme=${encodeURIComponent(theme)}`;
  item.append(cancel);
  return item;
}

function byTheme(lessons) {
  const groups = new Map();
  for (const lesson of lessons) {
    if (!groups.has(lesson.theme)) groups.set(lesson.theme, []);
    groups.get(lesson.theme).push(lesson);
  }
  return groups;
}

// v0.18：これまでのレッスンの画面（#archive）。押す入口は、テーマ一覧の下に出す
function showArchive(done) {
  const box = document.getElementById("archive-list");
  const entry = document.getElementById("archive-open");
  entry.hidden = !done.size;
  box.replaceChildren(...[...done].map(([theme, dates]) => {
    const item = el("li", "archive-item");
    const info = dates[0];
    if (info.photos.length) {
      // v0.21：写真を押すと、画面いっぱいに大きく見られる
      const open = el("button", "archive-photo");
      open.type = "button";
      open.setAttribute("aria-label", `${theme}の写真を大きく見る（${info.photos.length}枚）`);
      const image = el("img");
      image.src = info.photos[0];
      image.alt = "";
      image.loading = "lazy";
      open.append(image);
      if (info.photos.length > 1) open.append(el("span", "photo-count", `${info.photos.length}枚`));
      open.addEventListener("click", () => openLightbox(info.photos, theme));
      item.append(open);
    }
    const text = el("div", "archive-text");
    text.append(el("small", "", [...dates].reverse().map((lesson) => monthLabel([lesson])).filter((v, i, a) => a.indexOf(v) === i).join("・")));
    text.append(el("h3", "", theme));
    if (info.description) text.append(el("p", "", info.description));
    item.append(text);
    return item;
  }));
}

// v0.21：写真を大きく見る画面
const lightbox = document.getElementById("lightbox");
function openLightbox(urls, caption) {
  lightbox.querySelector(".lightbox-body").replaceChildren(makeCarousel(urls, caption, { auto: false }));
  lightbox.querySelector(".lightbox-caption").textContent = caption;
  lightbox.showModal();
}
lightbox.querySelector(".lightbox-close").addEventListener("click", () => lightbox.close());
// 写真の外側（暗いところ）を押しても閉じる
lightbox.addEventListener("click", (event) => {
  if (event.target === lightbox || event.target.classList.contains("lightbox-body")) lightbox.close();
});

async function showLessons() {
  list.textContent = "読み込み中…";
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/lessons?select=*,themes(name,description,details,photo,theme_photos(url,sort_order))&order=date`,
      { headers: { apikey: SUPABASE_KEY } }
    );
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const lessons = (await res.json())
      .filter((row) => row.themes)
      .map((row) => {
        // v0.19：写真は複数枚（並び順に）
        const photos = (row.themes.theme_photos ?? [])
          .filter((photo) => typeof photo.url === "string" && photo.url.startsWith("https://"))
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((photo) => photo.url);
        if (!photos.length && row.themes.photo) photos.push(row.themes.photo);
        return { ...row, theme: row.themes.name, description: row.themes.description,
          details: row.themes.details ?? "", photos, photo: photos[0] ?? null };
      });
    const coming = byTheme(lessons.filter((lesson) => lesson.date >= today()));
    const done = byTheme(lessons.filter((lesson) => lesson.date < today()).reverse()); // 新しい順

    const items = [...coming].map(([theme, dates]) => themeCard(theme, dates));
    if (!items.length) items.push(el("li", "empty", "これからの予定は、決まり次第こちらに掲載します"));
    // v0.18：これまでのレッスン（人数や残席は出さない）
    showArchive(done);
    list.replaceChildren(...items);
  } catch (error) {
    console.error(error);
    list.textContent = "日程を読み込めませんでした。時間をおいて開き直してください";
  }
}

showLessons();
