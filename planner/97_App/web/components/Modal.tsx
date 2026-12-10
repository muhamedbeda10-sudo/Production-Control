// The popups are the app's (kit/components/Modal, copied: ADR 0038): Modal, its sections and action bar, the side
// Drawer, and the popups' stack (Escape and Tab reach only the top one; POPUP_EVENT is told on the window when one
// opens or closes, so the page's bar drawn in Production-Control's top bar is held meanwhile: components/LiftedBar).
export { Drawer, FOCUSABLE, Modal, ModalActions, ModalSection, POPUP_EVENT, popupOpen, trapTab, useLayer, type ModalTone } from "@kit/components/Modal";
