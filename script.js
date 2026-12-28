// すべて架空の仮データ
const lessons = [
  { date: "2027-01-12", theme: "冬の紅茶（仮）", capacity: 6, booked: 2 },
  { date: "2027-02-09", theme: "冬の紅茶（仮）", capacity: 6, booked: 6 },
  { date: "2027-02-20", theme: "冬の紅茶（仮）", capacity: 6, booked: 4 },
  { date: "2027-03-09", theme: "春のお茶会（仮）", capacity: 6, booked: 0 },
  { date: "2027-03-23", theme: "春のお茶会（仮）", capacity: 6, booked: 5 },
  { date: "2027-05-11", theme: "ハーブの会（仮）", capacity: 6, booked: 1 },
  { date: "2027-06-15", theme: "初夏のお茶会（仮）", capacity: 6, booked: 3 },
  // 末尾に前の日付を置いて、並べ替えを確かめる
  { date: "2027-01-26", theme: "冬の紅茶（仮）", capacity: 6, booked: 1 },
].map(l => ({ ...l, start: "10:00", end: "12:00", fee: 5000 }));

const list = document.getElementById("list");

// 日付順に並べ替える
lessons.sort((a, b) => a.date.localeCompare(b.date));

for (const lesson of lessons) {
  const item = document.createElement("li");

  const date = document.createElement("strong");
  date.textContent = lesson.date;

  const detail = document.createElement("span");
  detail.textContent =
    `${lesson.theme}　${lesson.start}〜${lesson.end}　${lesson.fee.toLocaleString()}円`;

  // v0.2：残席は保存せず、毎回計算する
  const left = lesson.capacity - lesson.booked;
  const seats = document.createElement("div");
  if (left <= 0) {
    seats.textContent = "🈵 満席";
  } else {
    seats.textContent = `残席${left}名`;
  }

  item.append(date, detail, seats);
  list.append(item);
}