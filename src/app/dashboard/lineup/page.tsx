import { redirect } from 'next/navigation';

// «Расстановка» объединена с «Тактикой». Старую ссылку не ломаем — редиректим.
export default function LineupRedirect() {
  redirect('/dashboard/tactics');
}
