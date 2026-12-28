// v0.26：残席は、ページを開いた時点の数（ほかの方の申し込みで変わる）。その時刻と、受けられない場合があることを伝える
function seatsNote() {
  const time = new Date().toLocaleString("ja-JP", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
  const note = document.createElement("p");
  note.className = "seats-note";
  note.textContent = `残席は${time}時点の数です。お申し込みが重なると、ご参加いただけない場合があります。`;
  return note;
}
