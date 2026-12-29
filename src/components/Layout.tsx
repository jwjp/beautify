import { ArrowRight, Braces, Globe2, LockKeyhole } from 'lucide-react';
import type { Locale, Translations } from '../i18n';
import type { Route } from '../pages';
import { GithubIcon } from './GithubIcon';
import { PageLink } from './PageLink';
import { ThemeButton } from './ThemeButton';

export function Header({ route, t, onLocale }: { route: Route; t: Translations; onLocale: (locale: Locale) => void }) {
  const localeLink = (locale: Locale, label: string) => (
    <PageLink to={{ ...route, locale }} onOpen={() => onLocale(locale)} className={route.locale === locale ? 'selected' : ''}
      hrefLang={locale} lang={locale} aria-current={route.locale === locale ? 'true' : undefined}>{label}</PageLink>
  );
  return (
  <header className="topbar">
    <a className="brand" href="#top" aria-label="Beautify">
      <span className="brand-mark"><Braces size={23} strokeWidth={2.4} /></span>
      <span className="brand-word">beautify<span className="brand-dot">.</span></span>
    </a>
    <div className="topbar-right">
      <span className="topbar-tagline">{t.tagline}</span>
      <a className="github-link" href="https://github.com/jwjp/beautify" target="_blank" rel="noreferrer" aria-label={t.opensource} title={t.opensource}><GithubIcon size={19} /></a>
      <ThemeButton label={t.theme} />
      <nav className="language-switch" aria-label={t.language}>
        <Globe2 size={15} />{localeLink('en', 'EN')}<span className="language-divider">/</span>{localeLink('ko', '한국어')}
      </nav>
    </div>
  </header>
  );
}

export function Footer({ t }: { t: Translations }) {
  return (
  <footer><div className="footer-inner"><div className="footer-brand"><span className="brand-mark small"><Braces size={17} /></span><span>beautify<span className="brand-dot">.</span></span><span className="footer-divider" />{t.footer}</div><div className="footer-links"><span><LockKeyhole size={14} />{t.local}</span><a href="https://github.com/jwjp/beautify" target="_blank" rel="noreferrer"><GithubIcon size={15} />{t.opensource}<ArrowRight size={13} /></a></div></div></footer>
  );
}
