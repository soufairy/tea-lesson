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
  const [res, peopleRes, cancelRes] = await Promise.all([
    api("/rest/v1/reservations?select=*&order=created_at"),
    api("/rest/v1/participants?select=id,lesson_id,name,customer_id,status,customers(name)"),
    api("/rest/v1/cancel_requests?select=*&order=created_at"), // v0.22
  ]);
  const rows = res.ok ? await res.json() : null;
  const people = peopleRes.ok
    ? (await peopleRes.json()).map(({ customers, ...p }) => ({ ...p, name: customers?.name ?? p.name }))
    : [];
  const cancels = cancelRes.ok ? await cancelRes.json() : [];
  if (mine !== round || !accessToken) return;

  // 同じ人が一度に送った日をまとめる（v0.16より前の希望は1件ずつ）
  const groups = new Map();
  for (const row of rows ?? []) {
    const key = row.request_id ?? `single-${row.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const title = el("h2", "", rows ? `お申し込み ${groups.size}件` : "お申し込みを読み込めませんでした。開き直してください");
  requests.replaceChildren(title);
  if (typeof setBadge === "function") setBadge("requests", groups.size + cancels.length); // 下のタブの件数（参加希望＋キャンセル）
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
    // 同じ名前のお客様が1人だけなら、その方として確定する。いなければ新しいお客様になる
    // v0.24：専用リンクからの申し込みは、どのお客様か決まっている
    const same = customersNow.filter((customer) => first.customer_id ? customer.id === first.customer_id : sameName(customer.name, first.name));
    const visits = same.length === 1
      ? people.filter((p) => p.customer_id === same[0].id && p.status !== "cancelled"
          && (lessonsNow.find((l) => l.id === p.lesson_id)?.date ?? "") < today()).length : 0;
    card.append(el("p", "request-note",
      same.length === 1 ? first.customer_id ? `専用リンクからのお申し込みです（これまでの参加 ${visits}回）`
        : `お客様一覧の「${same[0].name}」さんとして記録します（これまでの参加 ${visits}回）`
      : same.length > 1 ? `同じ名前のお客様が${same.length}人います。新しいお客様として記録されるので、あとでお客様一覧で確かめてください`
      : "はじめてのお客様として、お客様一覧に登録します"));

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
      else if (lesson) line.append(el("small", "", `残席${left}名`));

      const ok = el("button", "", choose ? "この日で予約を確定する" : "予約を確定する");
      ok.type = "button";
      ok.disabled = !lesson || left <= 0;
      ok.addEventListener("click", () => {
        const extra = choose ? "\n選んでいたほかの日は、自動で取り下げます。" : "";
        if (!confirm(`${row.name} さんの ${dayLabel(lesson.date)} の予約を確定しますか？${extra}`)) return;
        ok.disabled = true;
        // 確定のたびに顧客一覧を読み直しているので、「全部参加したい」方の2日目以降も同じお客様になる
        const match = customersNow.filter((customer) => sameName(customer.name, row.name));
        const body = { rid: row.id, ...(match.length === 1 ? { cid: match[0].id } : {}) };
        act("rpc/approve_reservation", { method: "POST", body: JSON.stringify(body) },
          `${row.name} さんの予約を確定しました。LINEで連絡してください`);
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
  requests.hidden = false;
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
