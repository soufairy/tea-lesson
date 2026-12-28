// v0.17：お客様（顧客マスタ）の画面
// 「#customers」で一覧、「#customer-番号」でその方の参加履歴を見せる
// （script.js の api, say, save, showLessons, lessonsNow, customersNow, dayLabel, today を使う）
const customerBox = document.getElementById("customers");
const customerDialog = document.getElementById("customer-dialog");
const customerForm = document.getElementById("customer-form");
let editingCustomerId = null;
let customerRound = 0;
let customerSearch = "";

function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function currentCustomerView() {
  let hash = "";
  try {
    hash = decodeURIComponent(location.hash.slice(1));
  } catch {}
  if (hash === "customers") return { list: true };
  const match = hash.match(/^customer-(\d+)$/);
  return match ? { id: Number(match[1]) } : null;
}

async function showCustomers() {
  const round = ++customerRound;
  const view = currentCustomerView();
  if (!accessToken || !view) {
    customerBox.hidden = true;
    return;
  }
  const res = await api("/rest/v1/participants?select=id,lesson_id,status,customer_id,note&customer_id=not.is.null");
  const visits = res.ok ? await res.json() : [];
  if (round !== customerRound) return;

  // お客様ごとの参加履歴（予定の情報を重ねて、日付の新しい順）
  const history = new Map();
  for (const visit of visits) {
    const lesson = lessonsNow.find((item) => item.id === visit.lesson_id);
    if (!lesson) continue;
    if (!history.has(visit.customer_id)) history.set(visit.customer_id, []);
    history.get(visit.customer_id).push({ ...visit, lesson });
  }
  for (const list of history.values()) list.sort((a, b) => b.lesson.date.localeCompare(a.lesson.date));

  if (view.list) {
    renderCustomerList(history);
  } else {
    const linkRes = await api(`/rest/v1/customer_links?select=token&customer_id=eq.${view.id}`);
    const token = linkRes.ok ? (await linkRes.json())[0]?.token : null;
    const deviceRes = await api(`/rest/v1/my_devices?select=id&customer_id=eq.${view.id}`);
    const devices = deviceRes.ok ? (await deviceRes.json()).length : 0;
    if (round !== customerRound) return;
    renderCustomerDetail(view.id, history.get(view.id) ?? [], token, devices);
  }
  customerBox.hidden = false;
}

// v0.18.1：お母さんが一覧を開く場面に合わせて、絞り込みは3つだけにする
//   全員        … LINEで連絡が来た方を探す
//   久しぶりの方 … お誘いを送る相手を探す（最後の参加から半年以上、次の予約なし）
//   はじめての方 … 1回来てくださった方へのフォロー（参加1回、次の予約なし）
const CUSTOMER_FILTERS = {
  all: { label: "全員", hint: "お名前で探せます。次の予約がある方には印が付きます" },
  away: { label: "久しぶりの方", hint: "最後の参加から半年以上たち、次の予約がない方です。お誘いのLINEを送るときに" },
  first: { label: "はじめての方", hint: "1回参加して、次の予約がまだない方です。次回のご案内を送るときに" },
};
let customerFilter = "all";

// 今日から days 日前の日付（"2026-06-28" の形）
function daysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toLocaleDateString("sv-SE");
}

function customerFacts(customer, history) {
  const visits = (history.get(customer.id) ?? []).filter((visit) => visit.status === "confirmed");
  const done = visits.filter((visit) => visit.lesson.date < today()); // 新しい順
  const next = visits.filter((visit) => visit.lesson.date >= today()).at(-1); // いちばん近い予約
  return { customer, done, next, last: done[0]?.lesson.date ?? "" };
}

function matchesFilter(facts, key = customerFilter) {
  if (key === "away") return facts.done.length > 0 && !facts.next && facts.last < daysAgo(182);
  if (key === "first") return facts.done.length === 1 && !facts.next;
  return true;
}

function renderCustomerList(history) {
  const all = customersNow.map((customer) => customerFacts(customer, history));

  const search = node("input", "customer-search");
  search.type = "search";
  search.placeholder = "お名前・紹介者・メモで探す";
  search.value = customerSearch;
  const chips = node("div", "chips");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "絞り込み");
  const hint = node("p", "filter-hint");
  const list = node("ul", "customer-list");

  const draw = () => {
    customerSearch = search.value.trim();
    chips.replaceChildren(...Object.entries(CUSTOMER_FILTERS).map(([key, filter]) => {
      const n = all.filter((f) => matchesFilter(f, key)).length;
      const chip = node("button", key === customerFilter ? "chip on" : "chip", `${filter.label} ${n}`);
      chip.type = "button";
      chip.setAttribute("aria-pressed", String(key === customerFilter));
      chip.addEventListener("click", () => { customerFilter = key; draw(); });
      return chip;
    }));
    hint.textContent = CUSTOMER_FILTERS[customerFilter].hint;

    // 最近来てくださった順。まだ参加のない方は名前順で最後に
    const shown = all
      .filter((f) => matchesFilter(f))
      .filter((f) => !customerSearch || [f.customer.name, f.customer.line_name ?? "", f.customer.memo ?? "", f.customer.referrer ?? ""].some((text) => text.includes(customerSearch)))
      .sort((a, b) => b.last.localeCompare(a.last) || a.customer.name.localeCompare(b.customer.name, "ja"));

    list.replaceChildren(...shown.map(({ customer, done, next }) => {
      const item = node("li");
      const link = node("a", "customer-row");
      link.href = `#customer-${customer.id}`;
      const top = node("span", "customer-top");
      top.append(node("strong", "", customer.name));
      if (customer.line_name && customer.line_name !== customer.name) top.append(node("span", "line-name", `LINE：${customer.line_name}`));
      if (next) top.append(node("span", "next-badge", `次回 ${dayLabel(next.lesson.date)}`));
      link.append(top);
      link.append(node("small", "", done.length
        ? `前回 ${dayLabel(done[0].lesson.date)}・これまで ${done.length}回`
        : "まだ参加の記録はありません"));
      item.append(link);
      return item;
    }));
    if (!shown.length) list.append(node("li", "hint", customersNow.length ? "当てはまる方はいません" : "まだお客様がいません。参加者を登録すると、ここに並びます"));
  };
  search.addEventListener("input", draw);
  draw();

  const add = node("button", "", "＋ お客様を登録");
  add.type = "button";
  add.addEventListener("click", () => openCustomer(null));
  // v0.25：マイページのお知らせ。全員に同じ文を1回送ればよい
  const news = node("button", "", "マイページのお知らせ文をコピー");
  news.type = "button";
  news.addEventListener("click", async () => {
    const text = `ご予約の確認やキャンセルのご連絡ができる「マイページ」ができました🫖\n\n${new URL("mypage.html", location.href).href}\n\n最初に1回だけ、お名前と電話番号の下4桁を登録してください。確認が済むと、ご予約が表示されます。`;
    try {
      await navigator.clipboard.writeText(text);
      say("コピーしました。LINE公式アカウントから、皆さまにまとめて送れます");
    } catch (error) {
      console.error(error);
      prompt("この文をコピーしてください", text);
    }
  });
  customerBox.replaceChildren(node("h2", "", `お客様一覧（${all.length}名）`), search, chips, hint, list, add, news);
}

// v0.25：マイページの状態。ふだんはお客様が自分で登録する。専用リンクは、うまく登録できない方のための予備
function myPageBox(customer, token, devices) {
  const box = node("section", "link-box");
  box.append(node("h3", "", "マイページ"));
  box.append(node("p", "hint", devices || token ? `使えます${devices ? `（登録されたスマホ ${devices}台）` : "（専用リンク）"}` : "まだ登録がありません。お客様が申し込むか登録すると、使えるようになります。"));
  if (devices) {
    const off = node("button", "danger", "スマホの登録を外す");
    off.type = "button";
    off.addEventListener("click", async () => {
      if (!confirm(`${customer.name} さんのスマホの登録をすべて外しますか？\nスマホをなくしたときなどに使います。もう一度登録すれば、また見られます。`)) return;
      const res = await api(`/rest/v1/my_devices?customer_id=eq.${customer.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      say(res.ok ? "登録を外しました" : "登録を外せませんでした");
      showCustomers();
    });
    const row = node("div", "row");
    row.append(off);
    box.append(row);
  }
  const spare = node("details", "spare");
  spare.open = !!token;
  spare.append(node("summary", "", "うまく登録できない方には"), linkBox(customer, token));
  box.append(spare);
  return box;
}

// v0.24：お客様専用リンク。LINEで本人だけに送る（予備の方法）
function linkBox(customer, token) {
  const box = node("div", "spare-body");
  const row = node("div", "row");
  const issue = async () => {
    const res = await api("/rest/v1/rpc/issue_customer_link", { method: "POST", body: JSON.stringify({ cid: customer.id }) });
    say(res.ok ? "専用リンクを作りました" : "専用リンクを作れませんでした");
    if (res.ok) await showCustomers();
  };
  if (!token) {
    box.append(node("p", "hint", "この方専用のリンクを作って、LINEで送れます。開くだけでマイページが使えます。"));
    const make = node("button", "", "専用リンクを作る");
    make.type = "button";
    make.addEventListener("click", issue);
    row.append(make);
  } else {
    const url = new URL(`mypage.html#k=${token}`, location.href).href;
    const text = `${customer.name} さま\nご予約の確認やキャンセルのご連絡は、こちらの専用ページをご利用ください。\n${url}\n※ご本人専用のリンクです。ほかの方には送らないでください。`;
    box.append(node("p", "hint", "LINEで、必ずご本人に送ってください。"));
    const area = node("textarea", "link-text");
    area.readOnly = true;
    area.rows = 5;
    area.value = text;
    area.hidden = true;
    const copy = node("button", "primary", "LINE用の文をコピー");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        say(`コピーしました。${customer.name} さんのLINEに貼り付けてください`);
      } catch (error) {
        console.error(error);
        area.hidden = false;
        area.select();
        say("自動でコピーできませんでした。文を長押ししてコピーしてください");
      }
    });
    const again = node("button", "", "リンクを作り直す");
    again.type = "button";
    again.addEventListener("click", () => {
      if (confirm("リンクを作り直しますか？\n前に送ったリンクは使えなくなります。新しいリンクを送り直してください。")) issue();
    });
    box.append(area);
    row.append(copy, again);
  }
  box.append(row);
  return box;
}

function renderCustomerDetail(id, visits, token, devices) {
  const customer = customersNow.find((item) => item.id === id);
  if (!customer) {
    customerBox.replaceChildren(node("p", "hint", "このお客様は見つかりません（削除された可能性があります）"));
    return;
  }
  const title = node("h2", "", `${customer.name} さん`);
  const line = node("p", "line-name", customer.line_name ? `LINEの表示名：${customer.line_name}` : "LINEの表示名：未登録");
  const phone = node("p", "line-name", `電話番号の下4桁：${customer.phone4 || "未登録"}`);
  // v0.27：どこで知ったかと、ご紹介者
  const from = node("p", "line-name", `ご紹介者・つながり：${customer.referrer || "未登録"}`);
  if (customer.heard?.length) from.append(node("br"), `きっかけ：${customer.heard.join("・")}`);
  const confirmed = visits.filter((visit) => visit.status === "confirmed");
  const done = confirmed.filter((visit) => visit.lesson.date < today());
  const summary = node("p", "customer-summary",
    `参加 ${done.length}回・予定 ${confirmed.length - done.length}回・キャンセル ${visits.length - confirmed.length}回`);
  const memo = node("p", "customer-memo", customer.memo || "メモはありません");
  if (!customer.memo) memo.classList.add("empty");

  const table = node("ul", "customer-history");
  for (const visit of visits) {
    const row = node("li", visit.status === "cancelled" ? "cancelled" : "");
    const when = visit.lesson.date < today() ? "参加" : "予定";
    row.append(node("span", "", `${visit.lesson.date.slice(0, 4)}年${dayLabel(visit.lesson.date)}`));
    const theme = node("a", "", visit.lesson.theme);
    theme.href = "#" + encodeURIComponent(visit.lesson.theme);
    row.append(theme);
    row.append(node("small", "", visit.status === "cancelled" ? "キャンセル" : when));
    if (visit.note) row.append(node("span", "visit-note", `ひとこと：${visit.note}`)); // v0.27
    table.append(row);
  }
  if (!visits.length) table.append(node("li", "hint", "まだ参加の記録はありません"));

  const edit = node("button", "", "お名前・メモを編集");
  edit.type = "button";
  edit.addEventListener("click", () => openCustomer(customer));
  const remove = node("button", "danger", "このお客様を削除");
  remove.type = "button";
  remove.addEventListener("click", async () => {
    if (!confirm(`${customer.name} さんをお客様一覧から削除しますか？\n参加の記録は残りますが、お客様との結びつきは外れます。元に戻せません。`)) return;
    if (await save(`customers?id=eq.${customer.id}`, "DELETE")) location.hash = "#customers";
  });
  const back = node("a", "back-list", "← お客様一覧へ");
  back.href = "#customers";
  const row = node("div", "row");
  row.append(edit, remove);
  customerBox.replaceChildren(back, title, line, phone, from, summary, memo, myPageBox(customer, token, devices), node("h3", "", "参加の履歴"), table, row);
}

function openCustomer(customer) {
  editingCustomerId = customer ? customer.id : null;
  customerForm.reset();
  customerForm.elements.name.value = customer?.name ?? "";
  customerForm.elements.memo.value = customer?.memo ?? "";
  customerForm.elements.line_name.value = customer?.line_name ?? "";
  customerForm.elements.phone4.value = customer?.phone4 ?? "";
  customerForm.elements.referrer.value = customer?.referrer ?? "";
  document.getElementById("customer-title").textContent = customer ? "お客様の情報" : "お客様を登録";
  customerDialog.querySelector(".dialog-note").textContent = "";
  customerDialog.showModal();
  rememberForm(customerDialog);
  customerForm.elements.name.focus();
}

customerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = customerForm.elements.name.value.trim();
  const memo = customerForm.elements.memo.value.trim();
  const line_name = customerForm.elements.line_name.value.trim();
  const phone4 = customerForm.elements.phone4.value.trim();
  const referrer = customerForm.elements.referrer.value.trim();
  if (!name) return say("お名前を入力してください");
  const twin = customersNow.find((customer) => sameName(customer.name, name) && customer.id !== editingCustomerId);
  if (twin && !confirm(`「${name}」さんは、すでにお客様一覧にいます。別の方として登録しますか？`)) return;
  const ok = editingCustomerId
    ? await save(`customers?id=eq.${editingCustomerId}`, "PATCH", { name, memo, line_name, phone4, referrer })
    : await save("customers", "POST", { name, memo, line_name, phone4, referrer });
  if (ok) customerDialog.close();
});
document.getElementById("customer-cancel").addEventListener("click", () => {
  if (canClose(customerDialog)) customerDialog.close();
});
guardDialog(customerDialog); // 書きかけで閉じようとしたら確かめる

addEventListener("hashchange", showCustomers);
// 一覧が作り直されたら（保存のあとなど）、お客様の画面も作り直す
new MutationObserver(showCustomers).observe(document.getElementById("list"), { childList: true });
