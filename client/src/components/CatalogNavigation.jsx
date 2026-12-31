import React from 'react';
import {NavLink} from 'react-router-dom';
import {useAuth} from '../auth.jsx';
import {canOpenModule} from '../permissions.js';
const links = [
  ['/universities', 'universities', 'المقارنة وعروض PDF'],
  ['/programs', 'programs', 'البرامج والأسعار'],
  ['/scholarships', 'scholarships', 'دليل المنح'],
  ['/university-management', 'universities', 'إدارة الجامعات'],
  ['/catalog-management', 'catalogManagement', 'إدارة الدليل الدراسي']
];
export default function CatalogNavigation() {
  const {user} = useAuth();
  return <nav className="catalog-navigation" aria-label="أدوات الدليل الدراسي">
    {links.filter(([, module]) => canOpenModule(user, module)).map(([to, , label]) =>
      <NavLink key={to} to={to} className={({isActive}) => `catalog-nav-link${isActive ? ' active' : ''}`}>{label}</NavLink>)}
  </nav>;
}
