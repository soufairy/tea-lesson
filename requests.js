// v0.16：管理者に、届いた参加希望を「人ごと」にまとめて見せる（v0.17：お客様と結びつけて確定）
// （script.js の api, say, showLessons, lessonsNow, dayLabel, today を使う）
const requests = document.createElement("section");
requests.className = "office requests";
requests.hidden = true;
document.getElementById("list").before(requests);
let round = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function act(path, options, doneText) {
  const res = await api(`/rest/v1/${path}`, options);
  if (res.ok) say(doneText);
  else say((await res.json().catch(() => ({}))).message ?? "保存できませんでした");
  await showLessons();
}

async function showRequests() {
  const mine = ++round;
  if (!accessToken) { requests.hidden = true; requests.replaceChildren(); return; }
  const [res, peopleRes, cancelRes, deviceRes] = await Promise.all([
    api("/rest/v1/reservations?select=*&order=created_at"),
    api("/rest/v1/participants?select=id,lesson_id,name,customer_id,status,customers(name)"),
    api("/rest/v1/cancel_requests?select=*&order=created_at"), // v0.22
    api("/rest/v1/my_devices?select=id,name,phone4,line_name,created_at&customer_id=is.null&wants_page=is.true&order=created_at"), // v0.25
  ]);
  const rows = res.ok ? await res.json() : null;
  const people = peopleRes.ok
    ? (await peopleRes.json()).map(({ customers, ...p }) => ({ ...p, name: customers?.name ?? p.name }))
    : [];
  const cancels = cancelRes.ok ? await cancelRes.json() : [];
  const devices = deviceRes.ok ? await deviceRes.json() : [];
  if (mine !== round || !accessToken) return;

  // v0.29：日ごとの申し込みの数
  askedCounts = new Map();
  for (const row of rows ?? []) askedCounts.set(row.lesson_id, (askedCounts.get(row.lesson_id) ?? 0) + 1);
  paintAsked();

  // 同じ人が一度に送った日をまとめる（v0.16より前の希望は1件ずつ）
  const groups = new Map();
  for (const row of rows ?? []) {
    const key = row.request_id ?? `single-${row.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const title = el("h2", "", rows ? `お申し込み ${groups.size}件` : "お申し込みを読み込めませんでした。開き直してください");
  requests.replaceChildren(title);
  if (typeof setBadge === "function") setBadge("requests", groups.size + cancels.length + devices.length); // 下のタブの件数（申し込み＋キャンセル＋登録）
  if (rows && !groups.size) requests.append(el("p", "hint", "新しいお申し込みはありません"));

  for (const items of groups.values()) {
    const first = items[0];
    const choose = items.length > 1 && !first.want_all; // どれか1日を選ぶ希望
    const card = el("article", "request");
    const head = el("div", "request-head");
    const who = el("span", "request-who");
    who.append(el("strong", "", `${first.name} さん`));
    if (first.line_name && first.line_name !== first.name) who.append(el("small", "line-name", `LINE：${first.line_name}`));
    head.append(who);
    const when = new Date(first.created_at).toLocaleString("ja-JP", {
      month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
    head.append(el("small", "", `${when} 受付`));
    card.append(head);
    if (items.length > 1) {
      card.append(el("p", first.want_all ? "mode all" : "mode",
        first.want_all ? `選んだ${items.length}日すべてに参加したい` : `${items.length}日のうち、どれか1日でよい`));
    }
    if (first.note) card.append(el("p", "request-note", `ひとこと：${first.note}`));
    if (first.heard?.length) card.append(heardBox(first)); // v0.27
    // v0.25：どなたの予約にするか。登録済みのスマホからなら決まっている。はじめての方は選ぶ
    const known = first.customer_id ? customersNow.find((customer) => customer.id === first.customer_id) : null;
    const picker = known ? null : whoPicker(first, people);
    if (known) card.append(el("p", "request-note", `登録済みのお客様です（これまでの参加 ${visitCount(known.id, people)}回）`));
    else card.append(picker.box);

    const list = el("ul", "request-dates");
    for (const row of items) {
      const lesson = lessonsNow.find((l) => l.id === row.lesson_id);
      const left = lesson ? lesson.capacity - lesson.booked : 0;
      const line = el("li");
      const what = el("span", "request-what");
      if (lesson) what.append(el("strong", "", dayLabel(lesson.date)), el("small", "", lesson.theme));
      else what.append(el("strong", "", "削除された予定"));
      line.append(what);

      // 確定する前に気づきたいこと
      const warns = [];
      if (lesson && left <= 0) warns.push("満席");
      if (lesson && lesson.date < today()) warns.push("開催日が過ぎています");
      if (lesson && lesson.is_public === false) warns.push("ページに載せていない予定");
      if (people.some((p) => p.lesson_id === row.lesson_id && sameName(p.name, row.name) && p.status !== "cancelled")) warns.push("同じ名前の参加者がいます");
      if (warns.length) line.append(el("small", "warn", warns.join("・")));
      else if (lesson) line.append(el("small", askedCounts.get(lesson.id) > left ? "warn" : "", `あと${left}名・申し込み${askedCounts.get(lesson.id)}名`));

      const ok = el("button", "", choose ? "この日で予約を確定する" : "予約を確定する");
      ok.type = "button";
      ok.disabled = !lesson || left <= 0;
      ok.addEventListener("click", () => {
        const extra = (choose ? "\n選んでいたほかの日は、自動で取り下げます。" : "") + (known ? "" : `\n\n${picker.text()}`);
        if (!confirm(`${row.name} さんの ${dayLabel(lesson.date)} の予約を確定しますか？${extra}`)) return;
        ok.disabled = true;
        const cid = known ? known.id : picker.value();
        const body = { rid: row.id, ...(cid ? { cid } : {}) };
        act("rpc/approve_reservation", { method: "POST", body: JSON.stringify(body) },
          `${row.name} さんの予約を確定しました。マイページにも表示されます`);
      });
      line.append(ok);
      list.append(line);
    }
    card.append(list);

    const skip = el("button", "skip", items.length > 1 ? "お申し込みをまとめてお断りする" : "お断りする");
    skip.type = "button";
    skip.addEventListener("click", () => {
      if (!confirm(`${first.name} さんのお申し込みをお断りしますか？（元に戻せません）`)) return;
      act(`reservations?id=in.(${items.map((r) => r.id).join(",")})`, { method: "DELETE" },
        "取り下げました。LINEでお返事をしてください");
    });
    card.append(skip);
    requests.append(card);
  }
  showCancels(cancels, people);
  showDevices(devices, people);
  requests.hidden = false;
}

// v0.27：どこで知ったかと、ご紹介者。ご紹介者がお客様一覧にいるかも、あわせて見せる
function heardBox(row) {
  const isNew = !row.heard.includes("参加したことがある");
  const box = el("div", isNew ? "heard-box new" : "heard-box");
  if (isNew) box.append(el("strong", "", "はじめての方"));
  box.append(el("p", "", `きっかけ：${row.heard.join("・")}`));
  if (row.referrer) {
    box.append(el("p", "", `ご紹介者・つながり：${row.referrer}`));
    const found = findReferrer(row.referrer);
    if (found) {
      const link = el("a", "", `お客様一覧の ${found.name} さんを見る`);
      link.href = `#customer-${found.id}`;
      box.append(link);
    } else if (row.heard.includes("友人・知人の紹介")) {
      box.append(el("p", "heard-help", "このお名前は、お客様一覧に見つかりません。心当たりがなければ、お返事の前にLINEで確かめてください。"));
    }
  }
  return box;
}
// 「山田花子様」「山田花子さん」でも見つける。同じお名前が2人いるときは決めつけない
function findReferrer(text) {
  const same = customersNow.filter((customer) => sameName(customer.name, text.trim().replace(/(様|さま|さん)$/, "")));
  return same.length === 1 ? same[0] : null;
}

const visitCount = (id, people) => people.filter((p) => p.customer_id === id && p.status !== "cancelled"
  && (lessonsNow.find((l) => l.id === p.lesson_id)?.date ?? "") < today()).length;

// v0.25：お名前と電話番号の下4桁から、どのお客様かの候補を出して選んでもらう
// 下4桁が一致 → その方。未登録 → その方（確かめる）。違う → 別の方として扱う
function whoPicker(from, people, forPage = false) {
  const same = customersNow.filter((customer) => sameName(customer.name, from.name));
  const mark = (customer) => !customer.phone4 || !from.phone4 ? "下4桁は未登録" : customer.phone4 === from.phone4 ? "下4桁が一致" : "下4桁が違う";
  const hits = same.filter((customer) => mark(customer) === "下4桁が一致");
  const unknown = same.filter((customer) => mark(customer) === "下4桁は未登録");
  const guess = hits.length === 1 ? hits[0] : !hits.length && unknown.length === 1 ? unknown[0] : null;
  const box = el("div", "who-picker");
  if (from.phone4) box.append(el("p", "request-note", `電話番号の下4桁：${from.phone4}`));
  const select = el("select");
  select.append(new Option("新しいお客様として登録", ""));
  for (const customer of same) {
    select.append(new Option(`${customer.name} さん（${mark(customer)}）`, customer.id));
  }
  select.value = guess ? String(guess.id) : "";
  const warn = el("p", "warn-text");
  const picked = () => same.find((customer) => String(customer.id) === select.value);
  const text = () => {
    const customer = picked();
    // 予約にお名前が入っていないと、開けるようにしても予約は出ない
    if (!customer && forPage && !same.length) return "お客様一覧に、このお名前がありません。ご予約のある方なら、先に「予定」でその日の参加者のお名前を入れてください。";
    // 「参加したことがある」と答えたのに、一覧にお名前がない
    if (!customer && !same.length && from.heard?.includes("参加したことがある")) return "「参加したことがある」とのことですが、お客様一覧にまだお名前がありません。心当たりがなければ、LINEで確かめてください。確定すると、新しいお客様として登録します。";
    if (!customer) return same.length ? "同じお名前の方がいますが、別の新しいお客様として登録します。" : "はじめてのお客様として、お客様一覧に登録します。";
    const about = `これまでの参加 ${visitCount(customer.id, people)}回${customer.line_name ? `・LINE名 ${customer.line_name}` : ""}\n`;
    return about + (mark(customer) === "下4桁が一致" ? "お名前と下4桁が、登録と一致しています。"
      : mark(customer) === "下4桁が違う" ? "下4桁が登録と違います。LINEでご本人に確かめてから進めてください。"
      : "下4桁がまだ登録されていません。LINEの表示名などで、ご本人か確かめてください。");
  };
  const draw = () => {
    warn.textContent = text();
    warn.classList.toggle("fine", (!same.length && !forPage && !from.heard?.includes("参加したことがある")) || (!!picked() && mark(picked()) === "下4桁が一致"));
  };
  select.addEventListener("change", draw);
  draw();
  if (same.length) {
    const label = el("label", "", "どなたですか");
    label.append(select);
    box.append(label);
  }
  box.append(warn);
  return { box, text, value: () => (select.value ? Number(select.value) : null) };
}

// v0.25：マイページの登録。本人と確かめたら、その方の予約が見えるようになる
function showDevices(devices, people) {
  if (!devices.length) return;
  requests.append(el("h2", "cancel-title", `マイページの登録 ${devices.length}件`));
  for (const row of devices) {
    const card = el("article", "request");
    const head = el("div", "request-head");
    const who = el("span", "request-who");
    who.append(el("strong", "", `${row.name} さん`));
    if (row.line_name && row.line_name !== row.name) who.append(el("small", "line-name", `LINE：${row.line_name}`));
    head.append(who, el("small", "", `${new Date(row.created_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 受付`));
    const picker = whoPicker(row, people, true);
    const list = el("div", "cancel-choices");
    const ok = el("button", "primary", "ご本人と確認しました");
    ok.type = "button";
    ok.addEventListener("click", () => {
      if (!confirm(`${row.name} さんのマイページを開けるようにしますか？\n${picker.text()}`)) return;
      ok.disabled = true;
      const cid = picker.value();
      act("rpc/approve_device", { method: "POST", body: JSON.stringify({ did: row.id, ...(cid ? { cid } : {}) }) },
        `${row.name} さんのマイページを開けるようにしました`);
    });
    const no = el("button", "skip", "この登録を断る");
    no.type = "button";
    no.addEventListener("click", () => {
      if (confirm(`${row.name} さんの登録を断りますか？`)) act(`my_devices?id=eq.${row.id}`, { method: "DELETE" }, "登録を断りました");
    });
    list.append(ok, no);
    card.append(head, picker.box, list);
    requests.append(card);
  }
}

// v0.22：キャンセルの連絡。同じお名前の参加者を探して、確認したらキャンセルにする
function showCancels(cancels, people) {
  if (!cancels.length) return;
  requests.append(el("h2", "cancel-title", `キャンセルの連絡 ${cancels.length}件`));
  for (const row of cancels) {
    const lesson = lessonsNow.find((l) => l.id === row.lesson_id);
    const card = el("article", "request cancel");
    const head = el("div", "request-head");
    const who = el("span", "request-who");
    who.append(el("strong", "", `${row.name} さん`));
    if (row.line_name && row.line_name !== row.name) who.append(el("small", "line-name", `LINE：${row.line_name}`));
    head.append(who);
    const when = new Date(row.created_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    head.append(el("small", "", `${when} 受付`));
    card.append(head);
    const what = el("p", "request-what");
    what.append(el("strong", "", lesson ? dayLabel(lesson.date) : "削除された予定"), el("small", "", lesson?.theme ?? ""));
    card.append(what);
    if (row.note) card.append(el("p", "request-note", `ひとこと：${row.note}`));

    // 同じお名前（空白は無視）の参加者。いなければ、その日の参加者から選べるようにする
    const inLesson = people.filter((p) => p.lesson_id === row.lesson_id && p.status === "confirmed");
    const same = inLesson.filter((p) => (row.participant_id ? p.id === row.participant_id : sameName(p.name, row.name)));
    const choices = same.length ? same : inLesson;
    if (!same.length) {
      card.append(el("p", "warn-text", inLesson.length
        ? "同じお名前の参加者が見つかりません。LINEで確かめてから、下から選んでください"
        : "この日に確定している参加者がいません"));
    }
    const list = el("div", "cancel-choices");
    for (const person of choices) {
      const ok = el("button", "", `${person.name} さんの参加を取り消す`);
      ok.type = "button";
      ok.addEventListener("click", () => {
        if (!confirm(`${person.name} さんの ${lesson ? dayLabel(lesson.date) : ""} の参加を取り消しますか？\n席が1つ空きます。`)) return;
        ok.disabled = true;
        act("rpc/approve_cancel", { method: "POST", body: JSON.stringify({ rid: row.id, pid: person.id }) },
          `${person.name} さんの参加を取り消しました。LINEで受け付けたことをお知らせしてください`);
      });
      list.append(ok);
    }
    card.append(list);
    const skip = el("button", "skip", "取り消さずに片付ける");
    skip.type = "button";
    skip.addEventListener("click", () => {
      if (!confirm(`${row.name} さんの参加はそのままにして、この連絡を片付けますか？`)) return;
      act(`cancel_requests?id=eq.${row.id}`, { method: "DELETE" }, "取り下げました。LINEでお返事をしてください");
    });
    card.append(skip);
    requests.append(card);
  }
}
new MutationObserver(showRequests).observe(document.getElementById("list"), { childList: true });
