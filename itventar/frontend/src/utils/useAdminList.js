// Zajednicko za administratorske stranice: ucitavanje spiska i radnje sa porukom greske.
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';

export default function useAdminList(url) {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const fail = useCallback((e) => setError(e.response?.data?.detail || t('common.error')), [t]);
  const load = useCallback(() => api.get(url).then(r => setRows(r.data), fail), [url, fail]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn) => { setError(''); try { await fn(); } catch (e) { fail(e); } await load(); };
  return { rows, error, setError, load, run };
}
