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

function renderCustomerList(history) {
  const title = node("h2", "", `お客様一覧（${customersNow.length}名）`);
  const search = node("input", "customer-search");
  search.type = "search";
  search.placeholder = "お名前で探す";
  search.value = customerSearch;
  const list = node("ul", "customer-list");

  const draw = () => {
    customerSearch = search.value.trim();
    const shown = customersNow.filter((customer) => customer.name.includes(customerSearch));
    list.replaceChildren(...shown.map((customer) => {
      const visits = (history.get(customer.id) ?? []).filter((visit) => visit.status === "confirmed");
      const done = visits.filter((visit) => visit.lesson.date < today());
      const next = visits.filter((visit) => visit.lesson.date >= today()).at(-1); // いちばん近い予定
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
    if (!shown.length) list.append(node("li", "hint", customersNow.length ? "見つかりません" : "まだお客様がいません。参加者を登録すると、ここに並びます"));
  };
  search.addEventListener("input", draw);
  draw();

  const add = node("button", "", "＋ お客様を登録");
  add.type = "button";
  add.addEventListener("click", () => openCustomer(null));
  customerBox.replaceChildren(title, search, list, add);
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
