// v0.24：マイページ。v0.25：お客様が自分で登録し、管理者が本人と確かめると予約が見える
const $ = (id) => document.getElementById(id);
function el(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}
function dayLabel(text, withYear = false) {
  const [y, m, d] = text.split("-").map(Number);
  return `${withYear ? `${y}年` : ""}${m}月${d}日（${"日月火水木金土"[new Date(y, m - 1, d).getDay()]}）`;
}
const dayAfter = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("sv-SE");
};

// 「#k=」付きのリンクで開いたら鍵を覚えて、アドレス欄からは消す（画面を人に見せたり、リンクを共有したりしても漏れないように）
function takeToken() {
  const found = location.hash.match(/^#k=([0-9a-f]{64})$/);
  if (!found) return;
  setMyToken(found[1]);
  history.replaceState(null, "", location.pathname + location.search);
}

function showGuest(text) {
  if (text) $("guest-text").textContent = text;
  $("loading").hidden = true;
  $("mine").hidden = true;
  $("guest").hidden = false;
}

async function showMine() {
  if (!myToken()) return showGuest();
  let page;
  try {
    page = await callMine("my_page");
  } catch (error) {
    console.error(error);
    $("mine").hidden = true;
    $("loading").hidden = false;
    $("loading").textContent = "読み込めませんでした。通信の状態を確かめて、開き直してください。";
    return;
  }
  if (!page) {
    setMyToken(null);
    return showGuest("前の登録が使えなくなっています。お手数ですが、もう一度登録してください。");
  }
  const today = dayAfter(0);
  $("hello").textContent = `${page.name} さん`;

  // 確認待ち：予約はまだ出せない。申し込みの状況だけを見せる
  $("coming-box").hidden = page.pending;
  $("keep-box").hidden = page.pending;
  $("checking").hidden = !page.pending;
  if (page.pending) {
    $("checking").textContent = page.requests.length
      ? "お申し込みを受け付けました。ご予約が確定すると、ここに表示されます。"
      : page.wants_page
        ? "登録を受け付けました。ご本人の確認が済むと、ここにご予約が表示されます。しばらくしてから、もう一度開いてください。"
        : "お返事待ちのお申し込みはありません。ご不明な点は、LINEでお知らせください。";
  }

  // お申し込み中（同じ回に送った日は1つにまとめる）
  const groups = new Map();
  page.requests.forEach((r, i) => {
    const key = r.request_id ?? `one-${i}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  });
  $("waiting").hidden = !groups.size;
  $("waiting").querySelector("ul").replaceChildren(...[...groups.values()].map((rows) => {
    const item = el("li", "my-card");
    item.append(el("span", "state few", "お申し込み中"));
    for (const theme of new Set(rows.map((r) => r.theme))) {
      item.append(el("strong", "my-day", rows.filter((r) => r.theme === theme).map((r) => dayLabel(r.date)).join("・")), el("span", "my-theme", theme));
    }
    if (rows.length > 1) item.append(el("small", "", rows[0].want_all ? "選んだ日すべてに参加" : "このうち1日に参加"));
    return item;
  }));

  // これからのご予約
  const coming = page.bookings.filter((b) => b.status === "confirmed" && b.date >= today);
  $("coming").replaceChildren(...coming.map((b) => {
    const item = el("li", "my-card");
    item.append(el("span", b.cancel_pending ? "state few" : "state open", b.cancel_pending ? "キャンセル受付中" : "予約確定"));
    item.append(el("strong", "my-day", dayLabel(b.date, true)), el("span", "my-theme", b.theme));
    item.append(el("small", "", `${b.start.slice(0, 5)}〜${b.end.slice(0, 5)}　${b.fee.toLocaleString()}円`));
    if (b.cancel_pending) {
      item.append(el("small", "", "受け付けたら、LINEでお知らせします。"));
    } else if (b.date >= dayAfter(14)) {
      const button = el("button", "quiet", "キャンセルする");
      button.type = "button";
      button.addEventListener("click", () => openCancel(b));
      item.append(button);
    } else {
      item.append(el("small", "", "開催まで2週間を切っているため、キャンセルはLINEで直接ご連絡ください。"));
    }
    return item;
  }));
  if (!coming.length) {
    const none = el("li", "my-card");
    const link = el("a", "", "レッスンの一覧を見る");
    link.href = "./";
    none.append(el("span", "", "これからのご予約はありません。"), link);
    $("coming").append(none);
  }

  $("access").hidden = !page.access;
  $("access").querySelector("p").textContent = page.access ?? "";
  // 予約のある方には、一日の流れと持ち物もここに出す
  if (coming.length) {
    const cards = await guideCards();
    $("prepare").hidden = !cards.length;
    $("prepare-body").replaceChildren(...cards);
  } else {
    $("prepare").hidden = true;
  }

  const done = page.bookings.filter((b) => b.status === "confirmed" && b.date < today).reverse();
  $("history").hidden = !done.length;
  $("history").querySelector("ul").replaceChildren(...done.map((b) => {
    const item = el("li", "my-card past-card");
    item.append(el("small", "", dayLabel(b.date, true)), el("span", "my-theme", b.theme));
    return item;
  }));
  $("loading").hidden = true;
  $("guest").hidden = true;
  $("mine").hidden = false;
}

// ===== キャンセルの連絡 =====
const cancelDialog = $("cancel-dialog");
let cancelling = null;
function openCancel(booking) {
  cancelling = booking;
  $("cancel-what").textContent = `${dayLabel(booking.date, true)}\n${booking.theme}`;
  $("cancel-note").value = "";
  $("cancel-error").textContent = "";
  cancelDialog.showModal();
}
$("cancel-close").addEventListener("click", () => cancelDialog.close());
$("cancel-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("cancel-send");
  button.disabled = true;
  button.textContent = "送信中…";
  try {
    await callMine("my_cancel", { p_bookings: [cancelling.id], p_note: $("cancel-note").value.trim() });
    cancelDialog.close();
    await showMine();
    $("news").textContent = `${dayLabel(cancelling.date)}のキャンセルのご連絡を受け取りました。受け付けたら、LINEでお知らせします。`;
    $("news").hidden = false;
    scrollTo(0, 0);
  } catch (error) {
    console.error(error);
    $("cancel-error").textContent = error.forUser ?? "送信できませんでした。もう一度お試しいただくか、LINEでご連絡ください。";
  }
  button.textContent = "連絡する";
  button.disabled = false;
});

$("forget").addEventListener("click", () => {
  if (!confirm("この端末からマイページを消しますか？\nもう一度見るには、登録し直すか、保存した専用リンクを開いてください。")) return;
  setMyToken(null);
  showGuest();
});

// ===== はじめての登録 =====
for (const id of ["name", "phone4"]) $(id).addEventListener("input", () => ($(`${id}-error`).textContent = ""));
$("register").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("name").value.trim();
  const phone4 = phoneDigits($("phone4").value);
  if (name.length < 2) $("name-error").textContent = "お名前をフルネームで入れてください";
  if (!phone4) $("phone4-error").textContent = "電話番号の最後の4つの数字を入れてください";
  if (name.length < 2 || !phone4) return;
  const button = $("register-send");
  button.disabled = true;
  button.textContent = "送信中…";
  $("register-error").textContent = "";
  try {
    setMyToken(await callOpen("register_my_page", { p_name: name, p_phone4: phone4, p_line: $("line-name").value.trim() }));
    await showMine();
    scrollTo(0, 0);
  } catch (error) {
    console.error(error);
    $("register-error").textContent = error.forUser ?? "登録できませんでした。通信の状態を確かめて、もう一度お試しください。";
  }
  button.textContent = "登録する";
  button.disabled = false;
});

$("keep").addEventListener("click", async () => {
  const url = `${location.origin}${location.pathname}#k=${myToken()}`;
  try {
    await navigator.clipboard.writeText(url);
    $("keep").textContent = "コピーしました";
    setTimeout(() => ($("keep").textContent = "自分専用のリンクをコピー"), 3000);
  } catch (error) {
    console.error(error);
    prompt("このリンクを長押ししてコピーしてください", url);
  }
});

takeToken();
// すでに開いている画面で、専用リンクを開き直したとき
addEventListener("hashchange", () => {
  takeToken();
  showMine();
});
showMine();
