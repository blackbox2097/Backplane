// src/utils/collisions.js -- COLLISIONS_V1: tekst kolizije. c dolazi sa servera (services/collisions.py), cat = vrsta stavke uz koju stoji
import i18n from '../i18n';
import { fmtWhen } from './scheduleText';

// napomena, a ne kolizija: u kalendaru bez crvenog okvira
export const isNote = (c) => ['patch_patch', 'entry'].includes(c.kind);

export function collisionText(c, cat) {
  if (c.kind === 'entry') {        // rucna stavka i zakazani posao
    const what = cat === 'entry' ? `entry_${c.category}` : 'entry_job';
    return i18n.t(`schedule.collision.${what}`, { name: c.name, when: fmtWhen(c.at), servers: c.servers.length > 3 ? i18n.t('schedule.sub.servers', { count: c.servers.length }) : c.servers.join(', '),
      more: c.count > 1 ? ` ${i18n.t('schedule.collision.more', { count: c.count - 1 })}` : '' });
  }
  const side = ['script_script', 'patch_patch'].includes(c.kind) ? '' : `_${cat}`;
  return i18n.t(`schedule.collision.${c.kind}${side}`, { name: c.name, when: fmtWhen(c.at),
    more: c.count > 1 && c.kind !== 'starve' ? ` ${i18n.t('schedule.collision.more', { count: c.count - 1 })}` : '',
    servers: c.servers.length > 3 ? i18n.t('schedule.sub.servers', { count: c.servers.length }) : c.servers.join(', ') });
}
