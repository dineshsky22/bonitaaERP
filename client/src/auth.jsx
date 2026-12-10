import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import { ROLE_LABEL } from './format.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!getToken());
  const [catalogue, setCatalogue] = useState([]);
  const [roleInfo, setRoleInfo] = useState({ roles: [], features: {} });

  useEffect(() => {
    if (getToken()) {
      api.get('/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setLoading(false));
    }
    const onLogout = () => setUser(null);
    window.addEventListener('bonitaa:logout', onLogout);
    return () => window.removeEventListener('bonitaa:logout', onLogout);
  }, []);

  useEffect(() => {
    if (user) refreshCatalogue();
  }, [user?.id]);

  /** Reload modules, roles and feature switches (after the admin changes them). */
  const refreshCatalogue = () => Promise.all([
    api.get('/auth/modules').then(setCatalogue),
    api.get('/auth/roles').then(setRoleInfo),
    getToken() ? api.get('/auth/me').then(setUser) : null,
  ]).catch(() => {});

  /** Display name of a role, including roles the admin created. */
  const roleLabel = (key) => roleInfo.roles.find((r) => r.key === key)?.label || ROLE_LABEL[key] || key;

  const login = async (email, password) => {
    const { token, user } = await api.post('/auth/login', { email, password });
    setToken(token);
    setUser(user);
  };

  const logout = () => {
    setToken(null);
    setUser(null);
  };

  const isSuper = !!user && (user.role === 'owner' || user.role === 'admin');

  /** has('billing'): may this user open that module? Owner and admin get every module that is switched on. */
  const has = (key) => !!user?.modules?.includes(key);

  /**
   * can('manager','receptionist'): role check for actions inside a page. Owner and admin always pass.
   * A user with custom access gets the full feature set of each module they were given,
   * so for them this answers "was I given the module of the page I'm on?".
   */
  const can = (...roles) => {
    if (!user) return false;
    if (isSuper) return true;
    if (!user.custom_access) return roles.includes(user.role);
    const path = window.location.pathname;
    const mod = catalogue.find((m) => m.paths.some((p) => path === p || path.startsWith(p + '/')));
    return roles.length > 0 && !!mod && has(mod.key);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, can, has, isSuper, catalogue, roles: roleInfo.roles, features: roleInfo.features, roleLabel, refreshCatalogue }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
