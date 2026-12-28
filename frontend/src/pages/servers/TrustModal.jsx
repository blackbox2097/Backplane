// src/pages/servers/TrustModal.jsx -- SERVER_TRUST_V1: server se predstavlja drugacije nego ranije (backend: services/trust.py)
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { Alert, Modal, Spinner } from '../../components/ui';

// Prekid veze zbog identiteta stize kao last_error, i kroz WebSocket
export const isUntrusted = s => !!s?.last_error?.includes('Server nije potvrdjen');

const Print = ({ label, value }) => (
  <div>
    <div className="text-xs text-gray-500">{label}</div>
    <div className="font-mono text-xs text-gray-200 break-all">{value}</div>
  </div>
);

export default function TrustModal({ server, tenantId, onClose, onDone, onEdit }) {
  const { t } = useTranslation();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const url = `/tenants/${tenantId}/servers/${server?.id}/trust`;

  useEffect(() => {
    if (!server) return;
    let live = true;
    setItems(null); setError('');
    api.get(url).then(r => { if (live) setItems(r.data.filter(x => x.offered)); })
      .catch(e => { if (live) { setItems([]); setError(e.response?.data?.detail || t('common.loadError')); } });
    return () => { live = false; };
  }, [url, server]);   // eslint-disable-line react-hooks/exhaustive-deps

  const again = items?.some(x => x.needSecrets);
  const accept = async () => {
    setBusy(true); setError('');
    try {
      for (const x of items) await api.post(url, { kind: x.kind, fingerprint: x.offered });
      onDone();
    } catch (e) { setError(e.response?.data?.detail || t('common.error')); }
    setBusy(false);
  };

  return (
    <Modal open={!!server} onClose={onClose} title={t('servers.trust.title', { name: server?.name })}
      footer={<>
        <button className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        {again
          ? <button className="btn-primary" onClick={() => onEdit(server)}>{t('servers.trust.edit')}</button>
          : <button className="btn-danger" onClick={accept} disabled={busy || !items?.length}>{t('servers.trust.accept')}</button>}
      </>}>
      <div className="space-y-4 text-sm text-gray-300">
        {error && <Alert type="error" message={error} />}
        <p>{t('servers.trust.what')}</p>
        {!items ? <Spinner size={18} /> : items.length === 0 ? <p className="text-gray-500">{t('servers.trust.none')}</p> : items.map(x => (
          <div key={x.kind} className="border border-gray-800 rounded-lg p-3 space-y-2">
            <p className="text-xs font-medium text-gray-400">{t(`servers.trust.kind.${x.kind}`)}</p>
            <Print label={t('servers.trust.old', { at: x.at })} value={x.fingerprint} />
            <Print label={t('servers.trust.new', { at: x.now })} value={x.offered} />
          </div>
        ))}
        <p className="text-gray-400">{t(again ? 'servers.trust.moved' : 'servers.trust.when')}</p>
        {items?.some(x => x.kind === 'ssh') && !again && (
          <div className="text-xs text-gray-500">{t('servers.trust.check')}
            <code className="block mt-1 text-gray-300 break-all">for f in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -lf $f; done</code>
          </div>
        )}
      </div>
    </Modal>
  );
}
