import { useRef, useState } from 'react';
import { ApiError, upload } from '../api';
import { ErrorLine, Modal, useToast } from '../ui/ui';
import { errText } from './products';

// Offer cards from an Excel file: the chosen file is checked first (nothing is stored), its additions / changes / mistakes
// are listed, and "შენახვა" stores all of it. The file is the one "ექსპორტი" gives.

interface Check {
  Added: number;
  Changed: number;
  Unchanged: number;
  Errors: { Sheet: string; Row: number | null; Column: string | null; Message: string }[];
  Rows: { Kind: 'add' | 'edit'; Sheet: string; Row: number; Title: string; Changes: { Label: string; From: string | null; To: string }[] }[];
  Token: string;
}

export function CardImport({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<Check | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'check' | 'save' | null>(null);
  // a slower answer for a file that was replaced since is dropped
  const turn = useRef(0);

  const check = async (f: File) => {
    const mine = ++turn.current;
    setFile(f);
    setPlan(null);
    setError('');
    setBusy('check');
    try {
      const r = await upload<Check>('/partner/card/importCheck', f);
      if (mine === turn.current) setPlan(r);
    } catch (e) {
      if (mine === turn.current) setError(e instanceof ApiError ? e.message : 'ფაილი ვერ წავიკითხე - აირჩიე თავიდან');
    } finally {
      if (mine === turn.current) setBusy(null);
    }
  };
  const save = async () => {
    if (!file || !plan) return;
    setBusy('save');
    setError('');
    try {
      const r = await upload<{ Added: number; Changed: number }>('/partner/card/import', file, { Token: plan.Token });
      toast(`შენახულია: ახალი ${r.Added}, შეცვლილი ${r.Changed}`);
      onSaved();
      onClose();
    } catch (e) {
      // the cards or the file changed since the check: it has to be looked at again
      setPlan(null);
      setError(e instanceof ApiError ? errText(e) : 'ფაილი შეიცვალა - აირჩიე თავიდან');
      setBusy(null);
    }
  };

  const total = plan ? plan.Added + plan.Changed : 0;
  return (
    <Modal title="ბარათების იმპორტი" wide onClose={() => busy !== 'save' && onClose()}>
      <div className="imp">
        <p>აირჩიე ექსპორტით ჩამოტვირთული და შევსებული Excel ფაილი. ჯერ ნახავ, რა შეიცვლება - შენახვამდე არაფერი იცვლება.</p>
        <div className="pick">
          <label className="btn btn-ghost">
            {file ? 'სხვა ფაილი' : 'აირჩიე ფაილი'}
            <input
              type="file"
              aria-label="Excel ფაილი"
              accept=".xlsx"
              disabled={busy === 'save'}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = ''; // the same file can be chosen again after a correction
                if (f) void check(f);
              }}
            />
          </label>
          <span>{file?.name ?? 'ფაილი არჩეული არ არის'}</span>
        </div>
        {busy === 'check' && <p role="status">მოწმდება…</p>}
        {plan && (
          <div className="sum" role="status">
            <span>
              ახალი: <b>{plan.Added}</b>
            </span>
            <span>
              შეიცვლება: <b>{plan.Changed}</b>
            </span>
            <span>
              უცვლელი: <b>{plan.Unchanged}</b>
            </span>
            <span>
              შეცდომა: <b>{plan.Errors.length}</b>
            </span>
          </div>
        )}
        {plan && plan.Errors.length > 0 && (
          <>
            <ErrorLine error="გაასწორე ფაილში და აირჩიე თავიდან - შეცდომებით არაფერი ინახება" />
            <ul className="plan bad">
              {plan.Errors.map((x, i) => (
                <li key={i}>
                  <small>{[x.Sheet, x.Row && `სტრიქონი ${x.Row}`, x.Column].filter(Boolean).join(' · ')}</small>
                  {x.Message}
                </li>
              ))}
            </ul>
          </>
        )}
        {plan && !plan.Errors.length && !total && <p>ფაილში ცვლილება არ არის.</p>}
        {plan && !plan.Errors.length && total > 0 && (
          <ul className="plan">
            {plan.Rows.map((r) => (
              <li key={`${r.Sheet}|${r.Row}`}>
                <small>
                  {r.Sheet} · სტრიქონი {r.Row}
                </small>
                <b>
                  {r.Kind === 'add' ? 'ახალი' : 'შეიცვლება'}: {r.Title}
                </b>
                {r.Changes.map((c) => (
                  <div key={c.Label}>
                    {c.Label} - {c.From !== null && <s>{c.From}</s>} {c.From !== null && '→ '}
                    {c.To}
                  </div>
                ))}
              </li>
            ))}
          </ul>
        )}
        <ErrorLine error={error} />
        <div className="fbtns">
          <button type="button" className="btn btn-ghost" disabled={busy === 'save'} onClick={onClose}>
            გაუქმება
          </button>
          <button type="button" className="btn btn-green" disabled={!!busy || !plan || !!plan.Errors.length || !total} onClick={save}>
            {busy === 'save' ? 'ინახება…' : 'შენახვა'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
