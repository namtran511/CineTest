export const duties = {
  sales: "Bán vé",
  gate: "Soát vé",
  food: "Giao hàng",
  stock: "Kho",
  shift: "Quản lý ca",
  finance: "Kế toán",
  reprint: "In lại",
  approve: "Duyệt hoàn",
};
export const can = (user, ...keys) =>
  user?.role === "admin" || (user?.role === "staff" && keys.some((key) => user.duties?.includes(key)));
