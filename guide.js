// v0.24：ご案内（一日の流れ・持ち物）。文章は管理画面の「ご案内を編集」で書く
// 会場への行き方はここでは受け取れない（予約が確定した方のマイページだけに届く）
async function guideCards() {
  try {
    const res = await fetch("https://rvrlmehifqgyafqtsduq.supabase.co/rest/v1/guide?select=flow,items", {
      headers: { apikey: "sb_publishable_sUZvDJCEqzlZv1v33sBxmQ_ZFwBzXIC" },
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const guide = (await res.json())[0] ?? {};
    return [["一日の流れ", guide.flow], ["持ち物・服装", guide.items]].filter(([, text]) => text).map(([title, text]) => {
      const card = document.createElement("div");
      card.className = "guide-card";
      const head = document.createElement("h3");
      head.textContent = title;
      const body = document.createElement("p");
      body.className = "guide-text";
      body.textContent = text;
      card.append(head, body);
      return card;
    });
  } catch (error) {
    console.error(error);
    return [];
  }
}
