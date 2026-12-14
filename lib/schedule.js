export function preview(rows, existing, movies, blocked = [], now = Date.now()) {
  const calendar = [...existing];
  return rows.map((r) => {
    const movie = movies.find((m) => m.id === r.movieId);
    const time = Date.parse(r.startTime);
    const conflict = calendar.find(
      (x) =>
        x.roomId === r.roomId &&
        time <
          Date.parse(x.startTime) +
            60000 * ((x.duration || movies.find((m) => m.id === x.movieId)?.duration) + 15) &&
        Date.parse(x.startTime) < time + 60000 * (movie?.duration + 15),
    );
    const error =
      !movie || movie.status !== "now" || movie.ageRating === "C"
        ? "Phim chưa mở bán"
        : blocked.includes(r.roomId)
          ? "Bảo trì"
          : !(time > now)
            ? "Đã qua"
            : conflict
              ? "Trùng lịch hoặc thiếu 15 phút dọn phòng"
              : "";
    if (!error) calendar.push(r);
    return { ...r, error };
  });
}
