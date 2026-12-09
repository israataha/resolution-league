import { Link, usePathname } from 'expo-router';
import { useSession } from '@/auth/session';
import { BrandMark } from '@/components/BrandMark';
import { Icon } from '@/components/icons/Icon';
import { Avatar } from '@/components/ui/Avatar';

const links = [
  { href: '/', title: 'Home', icon: 'home-active' },
  { href: '/goals', title: 'Goals', icon: 'goals-active' },
  { href: '/find-leagues', title: 'Find leagues', icon: 'search' },
  { href: '/profile', title: 'Profile', icon: 'profile-active' },
] as const;

export function DesktopSidebar() {
  const { actor } = useSession();
  const path = usePathname();
  if (!actor) return null;
  return (
    <aside className="rl-sidebar">
      <Link href="/" asChild><a className="rl-wordmark"><BrandMark /><span>Resolution<br />League</span></a></Link>
      <nav aria-label="Main navigation">{links.map(link => {
        const current = path === link.href || (link.href === '/' && path.startsWith('/league/'));
        return <Link key={link.href} href={link.href} asChild><a aria-current={current ? 'page' : undefined} className={current ? 'current' : ''}>
          {link.href === '/profile' ? <Avatar actor={actor} size={26} /> : <Icon name={link.icon} size={26} />}
          <span>{link.title}</span>
        </a></Link>;
      })}</nav>
      <Link href="/profile" asChild><a className="rl-account"><Avatar actor={actor} size={40} /><span>{actor.displayName ?? actor.handle}<small>@{actor.handle}</small></span></a></Link>
    </aside>
  );
}
