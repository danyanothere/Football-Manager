// Единая кликабельная ссылка на публичный профиль клуба (badge + имя).
import Link from 'next/link';
import { ClubBadge } from './ui';

type Club = { id: string; name: string; short_name: string; primary_color: string; secondary_color: string };

export default function ClubLink({ club, size = 28, showName = true, className = '' }: {
  club: Club; size?: number; showName?: boolean; className?: string;
}) {
  return (
    <Link href={`/dashboard/clubs/${club.id}`}
      className={`inline-flex items-center gap-2.5 min-w-0 hover:text-[var(--accent)] transition-colors ${className}`}>
      <ClubBadge short={club.short_name} primary={club.primary_color} secondary={club.secondary_color} size={size} />
      {showName && <span className="font-medium truncate">{club.name}</span>}
    </Link>
  );
}
