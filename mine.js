// v0.24：お客様専用リンク（マイページ）の共通部品。reserve.html と mypage.html で使う
// 鍵は、申し込みか登録をしたときに受け取って、このスマホに覚えておく。「#k=」付きのリンクで開いても使える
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

// 電話番号の下4桁：全角で入れても半角にそろえる。4つの数字でなければ空を返す
function phoneDigits(text) {
  const digits = text.normalize("NFKC").trim();
  return /^\d{4}$/.test(digits) ? digits : "";
}

// 鍵を付けて、データベースの部品を呼ぶ（鍵がまだ無いときの登録・はじめての申し込みは callOpen）
const callMine = (name, body = {}) => callOpen(name, { p_token: myToken(), ...body });
async function callOpen(name, body) {
  const res = await fetch(`${URL_BASE}rpc/${name}`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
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
