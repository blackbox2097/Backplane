// src/utils/collisions.js -- COLLISIONS_V1: tekst kolizije. c dolazi sa servera (services/collisions.py), cat = vrsta stavke uz koju stoji
import i18n from '../i18n';
import { fmtWhen } from './scheduleText';

// napomena, a ne kolizija: u kalendaru bez crvenog okvira
export const isNote = (c) => c.kind === 'patch_patch';

export function collisionText(c, cat) {
  const side = ['script_script', 'patch_patch'].includes(c.kind) ? '' : `_${cat}`;
  return i18n.t(`schedule.collision.${c.kind}${side}`, { name: c.name, when: fmtWhen(c.at),
    more: c.count > 1 && c.kind !== 'starve' ? ` ${i18n.t('schedule.collision.more', { count: c.count - 1 })}` : '',
    servers: c.servers.length > 3 ? i18n.t('schedule.sub.servers', { count: c.servers.length }) : c.servers.join(', ') });
}
