import React from 'react';
import { createPortal } from 'react-dom';

/** Renders fixed modal and bottom-drawer overlays directly into document.body so parent stacking contexts never trap them underneath navigation docks. */
export const ModalPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
};
