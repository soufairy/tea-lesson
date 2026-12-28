// v0.13：管理者に、届いた参加希望を見せる（script.js の api, say, showLessons を使う）
const requests = document.createElement("section");
requests.className = "office";
requests.hidden = true;
document.getElementById("list").before(requests);
let round = 0;

async function showRequests() {
  const mine = ++round;
  if (!accessToken) { requests.hidden = true; requests.replaceChildren(); return; }
  const res = await api("/rest/v1/reservations?select=*&order=created_at");
  const rows = res.ok ? await res.json() : null;
  if (mine !== round || !accessToken) return;
  const title = document.createElement("h2");
  title.textContent = rows ? `参加希望 ${rows.length}件` : "参加希望を読み込めません（reserve.sql を確認）";
  requests.replaceChildren(title);
  for (const r of rows ?? []) {
    const lesson = lessonsNow.find((l) => l.id === r.lesson_id);
    const box = document.createElement("p");
    box.textContent = `${lesson?.date ?? ""} ${lesson?.theme ?? ""}／${r.name} ${r.note} `;
    for (const [label, path, options] of [
      ["確定", "rpc/approve_reservation", { method: "POST", body: JSON.stringify({ rid: r.id }) }],
      ["見送り", `reservations?id=eq.${r.id}`, { method: "DELETE" }],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", async () => {
        if (!confirm(`${r.name} さんを「${label}」にしますか？`)) return;
        button.disabled = true;
        const done = await api(`/rest/v1/${path}`, options);
        if (done.ok) say(`${label}にしました。LINEで返事をしてください`);
        else say((await done.json().catch(() => ({}))).message ?? "保存できませんでした");
        await showLessons();
      });
      box.append(button, " ");
    }
    requests.append(box);
  }
  requests.hidden = false;
}
new MutationObserver(showRequests).observe(document.getElementById("list"), { childList: true });
