import { useEffect } from 'react';
import { X } from 'lucide-react';
import { StaffCardFrontPreview, StaffCardPreview, type StaffCardPreviewData } from './StaffCardPreview.js';
import './card-preview-dialog.css';
import { t } from '../lib/i18n.js';
import { useDialogFocus } from '../lib/useDialogFocus.js';

export function CardPreviewDialog({ data, photoUrl, frontOnly = false, onClose }: { data: StaffCardPreviewData; photoUrl: string; frontOnly?: boolean; onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const dialogRef = useDialogFocus<HTMLElement>();
  return <div className="card-preview-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} className={`card-preview-modal${frontOnly ? ' card-preview-modal-single' : ''}`} role="dialog" aria-modal="true" aria-label={t('Employee card preview')}>
      <header><div><h2>{t('Card preview')}</h2><p>{t(frontOnly ? t('The front of the printed card') : t('Both sides, in the colours of this staff level'))}</p></div><button type="button" className="icon-btn" aria-label={t('Close preview')} onClick={onClose}><X size={18}/></button></header>
      {frontOnly ? <StaffCardFrontPreview data={data} photoUrl={photoUrl}/> : <StaffCardPreview data={data} photoUrl={photoUrl}/>}
    </section>
  </div>;
}
