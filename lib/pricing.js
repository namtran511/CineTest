// UTC+07 has no seasonal offset for Vietnamese screening dates.
export function quote(config, show, seats) {
  if (!show) return [];
  const local = new Date(Date.parse(show.startTime) + 25200000).toISOString();
  const date = local.slice(0, 10),
    time = local.slice(11, 16);
  const day = config?.holidays?.includes(date)
    ? "holiday"
    : [0, 6].includes(new Date(date).getUTCDay())
      ? "weekend"
      : "weekday";
  return seats.map((seat) => {
    const grade = config?.rooms?.[show.roomId]?.[seat] || "standard";
    const rule = config?.rules
      ?.filter(
        (r) =>
          r.grade === grade &&
          (r.day === "all" || r.day === day) &&
          date >= r.from &&
          date <= r.to &&
          time >= r.start &&
          time < r.end,
      )
      .sort((a, b) => b.priority - a.priority)[0];
    return { seat, grade, rule: rule?.id || null, amount: rule?.price ?? show.price };
  });
}
export function pair(config, show, seat) {
  if (config?.rooms?.[show?.roomId]?.[seat] !== "pair") return null;
  const n = Number(seat.slice(1));
  return seat[0] + (n % 2 ? n + 1 : n - 1);
}
export const sumLines = (lines) => lines.reduce((s, l) => s + l.amount, 0);
export const freeSeats = (lines, count) =>
  [...lines]
    .filter((l) => l.seat)
    .sort((a, b) => b.amount - a.amount || a.seat.localeCompare(b.seat))
    .slice(0, count);
export function allocate(lines, discount, count) {
  const free = freeSeats(lines, count);
  let gross = 0,
    used = 0;
  const base = sumLines(lines);
  return lines.map((line) => {
    gross += line.amount;
    const share = count
      ? free.includes(line)
        ? line.amount
        : 0
      : Math.round((gross * discount) / base) - used;
    used += share;
    return { ...line, discount: share };
  });
}
export function seatTitle(tariff, show, seat) {
  const line = quote(tariff, show, [seat])[0];
  return line
    ? seat +
        " · " +
        { standard: "Thường", vip: "VIP", pair: "Đôi (mua cả cặp)" }[line.grade] +
        " · " +
        line.amount.toLocaleString("vi-VN") +
        " đ"
    : "Ghế " + seat;
}

// Pair higher-value credits with higher fares. Store the credit on its own line
// so a later cancellation restores only the supplement actually collected.
export function applyCredits(lines, rewards) {
  const ranked = freeSeats(lines, rewards.length);
  const credits = [...rewards].sort(
    (a, b) => (b.faceValue ?? Infinity) - (a.faceValue ?? Infinity) || a.id.localeCompare(b.id),
  );
  return lines.map((line) => {
    const reward = credits[ranked.indexOf(line)];
    return reward
      ? { ...line, reward: reward.id, discount: Math.min(line.amount, reward.faceValue ?? line.amount) }
      : { ...line, discount: 0 };
  });
}
export const creditTotal = (lines, rewards) =>
  applyCredits(lines, rewards).reduce((sum, line) => sum + line.discount, 0);
export const promoPrice = (total, percent, cap) =>
  Math.max(total - (cap || total), Math.round((total * (100 - percent)) / 100));
export function currentPromo(p) {
  const today = new Date(Date.now() + 25200000).toISOString().slice(0, 10);
  return (!p.starts || p.starts <= today) && (!p.ends || p.ends >= today);
}
