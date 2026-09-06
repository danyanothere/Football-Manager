// Стоимость тренировки растёт с текущим уровнем характеристики.
export function trainCost(current: number) {
  return 5000 + current * current * 30;
}
