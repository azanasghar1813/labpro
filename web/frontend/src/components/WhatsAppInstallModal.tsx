// WhatsApp agent install modal — the 5 steps from PDF §4.1, verbatim.
// The download link is the vendor's own installer URL recorded in the spec.
export const WHATSAPP_INSTALLER_URL =
  'https://installer.pathcaresoft.com/pathcare_installers/whatsapp_dispatcher/WhatsApp%20Dispatcher%20Setup.exe';

export default function WhatsAppInstallModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Install WhatsApp Agent">
      <div className="modal">
        <h2>Install WhatsApp Agent</h2>
        <p>Follow these steps to connect WhatsApp to this lab:</p>
        <ol>
          <li>Download the installer from the link below.</li>
          <li>Run it on your computer (Windows).</li>
          <li>During setup, sign in with your WhatsApp account when prompted.</li>
          <li>Keep the agent running in the background.</li>
          <li>Come back here — the system will automatically detect the agent and show it as connected.</li>
        </ol>
        <p>
          <a href={WHATSAPP_INSTALLER_URL} target="_blank" rel="noreferrer">
            Download WhatsApp Dispatcher Setup (105.1 MB, Windows .exe)
          </a>
        </p>
        <button className="btn-primary" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
