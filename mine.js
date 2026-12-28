// v0.24：お客様専用リンク（マイページ）の共通部品。reserve.html と mypage.html で使う
// 鍵は LINE で届いたリンクの「#k=」の後ろにある。# より後ろは、サーバーの記録に残らない
const URL_BASE = "https://rvrlmehifqgyafqtsduq.supabase.co/rest/v1/";
const KEY = "sb_publishable_sUZvDJCEqzlZv1v33sBxmQ_ZFwBzXIC"; // 公開してよい鍵
const MY_KEY = "mallow-garden-my-key";
let tokenNow = null;

function myToken() {
  if (tokenNow) return tokenNow;
  try {
    return localStorage.getItem(MY_KEY);
  } catch {
    return null;
  }
}
function setMyToken(token) {
  tokenNow = token;
  try {
    if (token) localStorage.setItem(MY_KEY, token);
    else localStorage.removeItem(MY_KEY);
  } catch (error) {
    console.error(error); // 保存できない設定のブラウザでも、開いている間は使える
  }
}

// 専用リンクの鍵を付けて、データベースの部品を呼ぶ
async function callMine(name, body = {}) {
  const res = await fetch(`${URL_BASE}rpc/${name}`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: myToken(), ...body }),
  });
  const text = await res.text();
  if (!res.ok) {
    const error = new Error(text);
    try {
      const detail = JSON.parse(text);
      if (detail.code === "P0001") error.forUser = detail.message; // 決まりで断られた理由は、そのまま見せる
    } catch {}
    throw error;
  }
  return text ? JSON.parse(text) : null;
}
