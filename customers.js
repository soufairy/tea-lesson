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

  if (view.list) renderCustomerList(history);
  else renderCustomerDetail(view.id, history.get(view.id) ?? []);
  customerBox.hidden = false;
}

// v0.18：絞り込み・並べ替えと、ひと目で分かる数字
const CUSTOMER_FILTERS = {
  all: "全員",
  upcoming: "予定あり",
  repeat: "2回以上",
  first: "1回だけ",
  away: "半年以上お休み",
  none: "参加なし",
};
const CUSTOMER_SORTS = { recent: "最近の参加順", count: "参加回数の多い順", name: "名前順" };
let customerFilter = "all";
let customerSort = "recent";

// "2026-06-28" のような、今日から何日前かの日付
function daysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toLocaleDateString("sv-SE");
}

function customerFacts(customer, history) {
  const visits = (history.get(customer.id) ?? []).filter((visit) => visit.status === "confirmed");
  const done = visits.filter((visit) => visit.lesson.date < today()); // 新しい順
  const next = visits.filter((visit) => visit.lesson.date >= today()).at(-1); // いちばん近い予定
  return { customer, done, next, last: done[0]?.lesson.date ?? "" };
}

function matchesFilter(facts) {
  const half = daysAgo(182);
  switch (customerFilter) {
    case "upcoming": return !!facts.next;
    case "repeat": return facts.done.length >= 2;
    case "first": return facts.done.length === 1;
    case "away": return facts.done.length > 0 && !facts.next && facts.last < half;
    case "none": return facts.done.length === 0 && !facts.next;
    default: return true;
  }
}

function renderCustomerList(history) {
  const all = customersNow.map((customer) => customerFacts(customer, history));

  // ひと目で分かる数字
  const visited = all.filter((f) => f.done.length > 0);
  const repeaters = visited.filter((f) => f.done.length >= 2);
  const stats = node("div", "stats");
  for (const [label, value, note] of [
    ["お客様", `${all.length}名`, ""],
    ["予定あり", `${all.filter((f) => f.next).length}名`, ""],
    ["リピート率", visited.length ? `${Math.round((repeaters.length / visited.length) * 100)}%` : "—", "参加した方のうち2回以上"],
    ["平均の参加", visited.length ? `${(visited.reduce((n, f) => n + f.done.length, 0) / visited.length).toFixed(1)}回` : "—", "参加した方の平均"],
  ]) {
    const tile = node("div", "stat");
    tile.append(node("small", "", label), node("strong", "", value));
    if (note) tile.append(node("span", "", note));
    stats.append(tile);
  }

  const search = node("input", "customer-search");
  search.type = "search";
  search.placeholder = "お名前・メモで探す";
  search.value = customerSearch;

  // 絞り込み（押して切り替える札）と並べ替え
  const chips = node("div", "chips");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "絞り込み");
  const sort = node("select", "customer-sort");
  sort.setAttribute("aria-label", "並べ替え");
  for (const [key, label] of Object.entries(CUSTOMER_SORTS)) sort.append(new Option(label, key, false, key === customerSort));

  const count = node("p", "hint");
  const list = node("ul", "customer-list");

  const draw = () => {
    customerSearch = search.value.trim();
    customerSort = sort.value;
    chips.replaceChildren(...Object.entries(CUSTOMER_FILTERS).map(([key, label]) => {
      const n = all.filter((f) => { const keep = customerFilter; customerFilter = key; const ok = matchesFilter(f); customerFilter = keep; return ok; }).length;
      const chip = node("button", key === customerFilter ? "chip on" : "chip", `${label} ${n}`);
      chip.type = "button";
      chip.setAttribute("aria-pressed", String(key === customerFilter));
      chip.addEventListener("click", () => { customerFilter = key; draw(); });
      return chip;
    }));

    const shown = all
      .filter((f) => matchesFilter(f))
      .filter((f) => !customerSearch || f.customer.name.includes(customerSearch) || (f.customer.memo ?? "").includes(customerSearch))
      .sort((a, b) =>
        customerSort === "count" ? b.done.length - a.done.length || b.last.localeCompare(a.last)
        : customerSort === "name" ? a.customer.name.localeCompare(b.customer.name, "ja")
        : b.last.localeCompare(a.last) || a.customer.name.localeCompare(b.customer.name, "ja"));
    count.textContent = `${shown.length}名を表示`;

    list.replaceChildren(...shown.map(({ customer, done, next }) => {
      const item = node("li");
      const link = node("a", "customer-row");
      link.href = `#customer-${customer.id}`;
      link.append(node("strong", "", customer.name));
      const facts = [`参加 ${done.length}回`];
      if (done[0]) facts.push(`前回 ${dayLabel(done[0].lesson.date)}`);
      if (next) facts.push(`次回 ${dayLabel(next.lesson.date)}`);
      link.append(node("small", "", facts.join("・")));
      item.append(link);
      return item;
    }));
    if (!shown.length) list.append(node("li", "hint", customersNow.length ? "条件に合うお客様はいません" : "まだお客様がいません。参加者を登録すると、ここに並びます"));
  };
  search.addEventListener("input", draw);
  sort.addEventListener("change", draw);
  draw();

  const add = node("button", "", "＋ お客様を登録");
  add.type = "button";
  add.addEventListener("click", () => openCustomer(null));
  const tools = node("div", "customer-tools");
  tools.append(count, sort);
  customerBox.replaceChildren(node("h2", "", "お客様一覧"), stats, search, chips, tools, list, add);
}

function renderCustomerDetail(id, visits) {
  const customer = customersNow.find((item) => item.id === id);
  if (!customer) {
    customerBox.replaceChildren(node("p", "hint", "このお客様は見つかりません（削除された可能性があります）"));
    return;
  }
  const title = node("h2", "", `${customer.name} さん`);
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
    row.append(node("span", "", dayLabel(visit.lesson.date)));
    const theme = node("a", "", visit.lesson.theme);
    theme.href = "#" + encodeURIComponent(visit.lesson.theme);
    row.append(theme);
    row.append(node("small", "", visit.status === "cancelled" ? "キャンセル" : when));
    table.append(row);
  }
  if (!visits.length) table.append(node("li", "hint", "まだ参加の記録はありません"));

  const edit = node("button", "", "お名前・メモを編集");
  edit.type = "button";
  edit.addEventListener("click", () => openCustomer(customer));
  const remove = node("button", "danger", "このお客様を削除");
  remove.type = "button";
  remove.addEventListener("click", async () => {
    if (!confirm(`${customer.name} さんを顧客一覧から削除しますか？\n参加の記録は残りますが、お客様との結びつきは外れます。元に戻せません。`)) return;
    if (await save(`customers?id=eq.${customer.id}`, "DELETE")) location.hash = "#customers";
  });
  const back = node("a", "back-list", "← お客様一覧へ");
  back.href = "#customers";
  const row = node("div", "row");
  row.append(edit, remove);
  customerBox.replaceChildren(back, title, summary, memo, node("h3", "", "参加の履歴"), table, row);
}

function openCustomer(customer) {
  editingCustomerId = customer ? customer.id : null;
  customerForm.reset();
  customerForm.elements.name.value = customer?.name ?? "";
  customerForm.elements.memo.value = customer?.memo ?? "";
  document.getElementById("customer-title").textContent = customer ? "お客様の情報" : "お客様を登録";
  customerDialog.querySelector(".dialog-note").textContent = "";
  customerDialog.showModal();
  customerForm.elements.name.focus();
}

customerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = customerForm.elements.name.value.trim();
  const memo = customerForm.elements.memo.value.trim();
  if (!name) return say("お名前を入力してください");
  const twin = customersNow.find((customer) => customer.name === name && customer.id !== editingCustomerId);
  if (twin && !confirm(`「${name}」さんは、すでに顧客一覧にいます。別の方として登録しますか？`)) return;
  const ok = editingCustomerId
    ? await save(`customers?id=eq.${editingCustomerId}`, "PATCH", { name, memo })
    : await save("customers", "POST", { name, memo });
  if (ok) customerDialog.close();
});
document.getElementById("customer-cancel").addEventListener("click", () => customerDialog.close());
customerDialog.addEventListener("click", (event) => {
  if (event.target === customerDialog) customerDialog.close();
});

addEventListener("hashchange", showCustomers);
// 一覧が作り直されたら（保存のあとなど）、お客様の画面も作り直す
new MutationObserver(showCustomers).observe(document.getElementById("list"), { childList: true });
