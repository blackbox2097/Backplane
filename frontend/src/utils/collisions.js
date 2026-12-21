// src/utils/collisions.js -- COLLISIONS_V1: tekst kolizije. c dolazi sa servera (services/collisions.py), cat = vrsta stavke uz koju stoji
import i18n from '../i18n';
import { fmtWhen } from './scheduleText';

export function collisionText(c, cat) {
  const side = c.kind === 'script_script' ? '' : `_${cat}`;
  return i18n.t(`schedule.collision.${c.kind}${side}`, { name: c.name, when: fmtWhen(c.at),
    more: c.count > 1 && c.kind !== 'starve' ? ` ${i18n.t('schedule.collision.more', { count: c.count - 1 })}` : '',
    servers: c.servers.length > 3 ? i18n.t('schedule.sub.servers', { count: c.servers.length }) : c.servers.join(', ') });
}
