// v0.29：募集の状態。一斉募集の間は、残席の数を出さない
// （申し込みがいくつ来ていても、確定するまで残席は減らないので、数を出すと誤解される）
// 一度満席になった日に空きが出たら「追加募集」になり、残席を出す
function seatsState(lesson) {
  const left = lesson.capacity - lesson.booked;
  if (left <= 0) return { kind: "full", text: "満席" };
  if (lesson.extra) return { kind: "extra", text: `追加募集・残席${left}名` };
  return { kind: "open", text: "募集中" };
}

// 注意書き。残席を出しているときは、それがいつの数かも伝える（v0.26）
function seatsNote(hasExtra) {
  const time = new Date().toLocaleString("ja-JP", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
  const note = document.createElement("p");
  note.className = "seats-note";
  note.textContent = hasExtra
    ? `残席は${time}時点の数です。お申し込みが重なると、ご参加いただけない場合があります。`
    : "定員を超えるお申し込みがあった日は、ご参加いただけない場合があります。";
  return note;
}
