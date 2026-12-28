// v0.19：写真を横に並べて、自動で切り替える部品（お客様向けと管理画面の両方で使う）
// 指で横にめくることもできる。動きを減らす設定の方には、自動では動かさない
function makeCarousel(urls, alt, { auto = true } = {}) {
  const box = document.createElement("div");
  box.className = "photo carousel";
  const track = document.createElement("div");
  track.className = "track";
  urls.forEach((url, i) => {
    const image = document.createElement("img");
    image.src = url;
    image.alt = urls.length > 1 ? `${alt}（${i + 1}/${urls.length}）` : alt;
    image.loading = i === 0 ? "eager" : "lazy";
    track.append(image);
  });
  box.append(track);
  if (urls.length < 2) return box;

  const dots = document.createElement("div");
  dots.className = "dots";
  const buttons = urls.map((_, i) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.setAttribute("aria-label", `${i + 1}枚目の写真`);
    dot.addEventListener("click", () => {
      touched = Date.now();
      go(i);
    });
    dots.append(dot);
    return dot;
  });
  box.append(dots);

  let current = 0;
  let touched = 0;
  const go = (i) => track.scrollTo({ left: track.clientWidth * i, behavior: "smooth" });
  const mark = () => {
    current = Math.round(track.scrollLeft / Math.max(track.clientWidth, 1));
    buttons.forEach((dot, i) => dot.classList.toggle("on", i === current));
  };
  track.addEventListener("scroll", mark, { passive: true });
  track.addEventListener("pointerdown", () => (touched = Date.now()));
  track.addEventListener("touchstart", () => (touched = Date.now()), { passive: true });
  mark();

  const still =
    document.documentElement.hasAttribute("data-reduce-motion") ||
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (auto && !still) {
    const timer = setInterval(() => {
      if (!box.isConnected) return clearInterval(timer); // 画面から消えたら止める
      if (Date.now() - touched < 8000 || box.closest("[hidden]")) return; // さわった直後と、隠れているときは動かさない
      go((current + 1) % urls.length);
    }, 4500);
  }
  return box;
}
