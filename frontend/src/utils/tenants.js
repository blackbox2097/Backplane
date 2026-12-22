// src/utils/tenants.js -- TENANT_GATE_V1: spisak tenanata i izabrani tenant u aplikaciji, ponovo sa servera.
// Zove se posle svake izmene tenanata, da izbor na vrhu strane odmah zna za novi, preimenovani ili obrisani.
import api from '../services/api';
import useAuthStore from '../store/authStore';

export async function refreshTenants() {
  try {
    const { data } = await api.get('/auth/me');
    const tenants = data.tenants || [];
    const now = useAuthStore.getState().activeTenant;
    useAuthStore.setState({ tenants, activeTenant: tenants.find(x => x.id === now?.id) || tenants[0] || null });
  } catch {}
}
