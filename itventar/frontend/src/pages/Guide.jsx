// ITVENTAR_GUIDE_V1 -- strana "Uputstvo". Tekst je u src/guide/sr.md i en.md, slike u src/guide/img/<jezik>-<ime>.webp (pravi ih itventar/guide_shots.py).
// Podrzan je samo deo Markdown-a koji uputstvo koristi: ## Naslov {#id}, pasusi, liste, tabele, slike, **podebljano** i `kod`. Poglavlje {#admin} vidi samo administrator.
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import useAuthStore from '../store/authStore';
import { Select } from '../components/ui';
import sr from '../guide/sr.md?raw';
import en from '../guide/en.md?raw';
import SIZES from '../guide/sizes.json';

const IMG = import.meta.glob('../guide/img/*.webp', { eager: true, query: '?url', import: 'default' });
const TEXT = { sr, en };

const inline = (s) => s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) => (p.startsWith('**') ? <strong key={i} className="font-medium text-gray-100">{p.slice(2, -2)}</strong>
  : p.startsWith('`') ? <code key={i} className="px-1.5 py-0.5 rounded bg-gray-800 text-gray-200 text-[0.9em]">{p.slice(1, -1)}</code> : p));

function Block({ text, lang }) {
  const lines = text.split('\n'), img = text.match(/^!\[(.*)\]\((.+)\)$/);
  if (img) {
    const name = `${lang}-${img[2]}`, src = IMG[`../guide/img/${name}.webp`], [w, h] = SIZES[name];      // da postoje, proverava itventar/build.py
    return <figure><a href={src} target="_blank" rel="noopener"><img src={src} alt={img[1]} loading="lazy" width={w} height={h} style={{ width: `min(100%, ${w}px, ${34 * w / h}rem)` }} className="h-auto rounded-lg border border-gray-800" /></a><figcaption className="mt-1.5 text-xs text-gray-500">{img[1]}</figcaption></figure>;
  }
  if (lines[0].startsWith('- ')) return <ul className="list-disc pl-5 space-y-1.5">{lines.map((l, i) => <li key={i}>{inline(l.slice(2))}</li>)}</ul>;
  if (/^\d+\. /.test(lines[0])) return <ol className="list-decimal pl-5 space-y-1.5">{lines.map((l, i) => <li key={i}>{inline(l.replace(/^\d+\. /, ''))}</li>)}</ol>;
  if (lines[0].startsWith('|')) {
    const [head, , ...rows] = lines.map(l => l.slice(1, -1).split('|').map(c => c.trim()));
    return <div className="overflow-x-auto rounded-lg border border-gray-800"><table className="w-full text-sm">
      <thead className="bg-gray-800/40 text-left text-gray-300"><tr>{head.map((c, i) => <th key={i} className="px-3 py-2 font-medium">{c}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-gray-800 align-top">{r.map((c, j) => <td key={j} className={clsx('px-3 py-2', !j && 'text-gray-200 whitespace-nowrap')}>{inline(c)}</td>)}</tr>)}</tbody></table></div>;
  }
  return <p>{inline(text)}</p>;
}

function parse(md) {
  const [intro, ...parts] = md.trim().split(/^## /m), blocks = (s) => s.trim().split(/\n\s*\n/).filter(Boolean);
  return { intro: blocks(intro), sections: parts.map(p => { const [, title, id] = p.match(/^(.*?)\s*\{#([\w-]+)\}/); return { id, title, blocks: blocks(p.slice(p.indexOf('\n'))) }; }) };
}

export default function Guide() {
  const { t, i18n } = useTranslation();
  const { user } = useAuthStore();
  const { hash } = useLocation();
  const lang = TEXT[i18n.language] ? i18n.language : 'sr';
  const doc = useMemo(() => { const d = parse(TEXT[lang]); return { ...d, sections: d.sections.filter(s => s.id !== 'admin' || user?.role === 'admin') }; }, [lang, user?.role]);
  const [at, setAt] = useState(doc.sections[0].id);
  const go = (id, smooth = true) => { setAt(id); document.getElementById(id)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }); };
  useEffect(() => { if (hash) go(hash.slice(1), false); }, [hash]);
  // poglavlje koje se cita: poslednje ciji je naslov prosao gornju trecinu strane
  useEffect(() => {
    const box = document.querySelector('main'); if (!box) return undefined;
    const on = () => {
      const line = box.getBoundingClientRect().top + box.clientHeight / 3, end = box.scrollTop + box.clientHeight > box.scrollHeight - 4;
      const passed = doc.sections.filter(s => (document.getElementById(s.id)?.getBoundingClientRect().top ?? Infinity) < line);
      setAt((end ? doc.sections.at(-1) : passed.at(-1) || doc.sections[0]).id);
    };
    box.addEventListener('scroll', on, { passive: true });
    return () => box.removeEventListener('scroll', on);
  }, [doc]);
  return (
    <div className="max-w-6xl">
      <h1 className="text-xl font-semibold text-gray-100">{t('guide.title')}</h1>
      <p className="text-xs text-gray-500 mt-1">{t('guide.version', { v: __APP_VERSION__ })}</p>
      <div className="lg:hidden sticky -top-4 z-10 -mx-4 px-4 py-3 bg-gray-950 border-b border-gray-800">
        <Select className="input" value={at} onChange={e => go(e.target.value)} aria-label={t('guide.contents')}>{doc.sections.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</Select>
      </div>
      <div className="flex gap-10 mt-4">
        <nav className="hidden lg:block w-52 flex-shrink-0 sticky top-0 self-start max-h-[calc(100vh-4rem)] overflow-y-auto" aria-label={t('guide.contents')}>
          {doc.sections.map(s => <button key={s.id} type="button" onClick={() => go(s.id)} className={clsx('block w-full text-left px-3 py-1.5 text-sm border-l-2 transition-colors', at === s.id ? 'border-brand-500 text-brand-300' : 'border-gray-800 text-gray-400 hover:text-gray-100')}>{s.title}</button>)}
        </nav>
        <article className="min-w-0 flex-1 max-w-3xl space-y-10 pb-16 text-[15px] leading-relaxed text-gray-300">
          <div className="space-y-4">{doc.intro.map((b, i) => <Block key={i} text={b} lang={lang} />)}</div>
          {doc.sections.map(s => <section key={s.id} id={s.id} className="space-y-4 scroll-mt-16 lg:scroll-mt-0"><h2 className="text-lg font-semibold text-gray-100">{s.title}</h2>{s.blocks.map((b, i) => <Block key={i} text={b} lang={lang} />)}</section>)}
        </article>
      </div>
    </div>
  );
}
