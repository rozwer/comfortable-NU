/**
 * 日付選択モーダルコンポーネント
 * 課題の非表示期限の設定
 */
import { icon } from "../features/shared/icons";
import React, { useState } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from './helper';

interface DatepickerModalProps {
  dark: boolean;
  onClose: () => void;
  onSave: (date: Date) => void;
  /** 課題の締切（秒） */
  due: number;
  overlayFullScreen?: boolean;
}

/**
 * 日付選択モーダルコンポーネント
 * 年月日時を選択できるUIを提供します
 */
export const DatepickerModal: React.FC<DatepickerModalProps> = ({ dark, due, onClose, onSave, overlayFullScreen }) => {
  // 多言語対応
  const title = useTranslation('datepicker_modal_title');
  const yearLabel = useTranslation('datepicker_modal_year');
  const monthLabel = useTranslation('datepicker_modal_month');
  const dayLabel = useTranslation('datepicker_modal_day');
  const hourLabel = useTranslation('datepicker_modal_hour');
  const cancelText = useTranslation('datepicker_modal_cancel');
  const saveText = useTranslation('datepicker_modal_save');

  // 現在時刻から初期値を設定
  const now = new Date();
  // 隠したまま締切を過ぎないよう、1 週間後か締切の前日の早い方にする。
  const HOUR = 3600e3;
  const initDate = new Date(Math.max(now.getTime() + HOUR, Math.min(now.getTime() + 7 * 24 * HOUR, due * 1000 - 24 * HOUR)));
  const invalidDate = useTranslation("future_date_required");

  const [year, setYear] = useState(initDate.getFullYear());
  const [month, setMonth] = useState(initDate.getMonth() + 1);
  const [day, setDay] = useState(initDate.getDate());
  const [hour, setHour] = useState(initDate.getHours());

  // モーダル外側をクリックした時に閉じる
  const handleOutsideClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const daysInSelectedMonth = new Date(year, month, 0).getDate();
  const selectedDay = Math.min(day, daysInSelectedMonth);
  const selected = new Date(year, month - 1, selectedDay, hour);
  const past = selected <= now;

  const overlayClass = overlayFullScreen
    ? "cs-datepicker-overlay cs-datepicker-overlay--fullscreen"
    : "cs-datepicker-overlay cs-datepicker-overlay--minisakai";

  const modal = (
    <div className={overlayClass} data-cs-theme={dark ? "dark" : "light"} onClick={handleOutsideClick}>
      <div className="cs-datepicker-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="cs-datepicker-header">
          <h3>{title}</h3>
          <button className="cs-datepicker-close-button" aria-label={cancelText} onClick={onClose} dangerouslySetInnerHTML={{ __html: icon("close") }} />
        </div>

        <div className="cs-datepicker-content">
            <div className="cs-datepicker-row">
              <div className="cs-datepicker-field">
                <label>{yearLabel}</label>
                <select aria-label={yearLabel}
                  value={year}
                  onChange={(e) => setYear(parseInt(e.target.value))}
                >
                  {Array.from({ length: 3 }, (_, i) => now.getFullYear() + i).map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>

              <div className="cs-datepicker-field">
                <label>{monthLabel}</label>
                <select aria-label={monthLabel}
                  value={month}
                  onChange={(e) => setMonth(parseInt(e.target.value))}
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>

              <div className="cs-datepicker-field">
                <label>{dayLabel}</label>
                <select aria-label={dayLabel}
                  value={selectedDay}
                  onChange={(e) => setDay(parseInt(e.target.value))}
                >
                  {Array.from({ length: daysInSelectedMonth }, (_, i) => i + 1).map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>

              <div className="cs-datepicker-field">
                <label>{hourLabel}</label>
                <select aria-label={hourLabel}
                  value={hour}
                  onChange={(e) => setHour(parseInt(e.target.value))}
                >
                  {Array.from({ length: 24 }, (_, i) => i).map(h => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </div>
            </div>

          {past && <p className="cs-refresh-error" role="status">{invalidDate}</p>}
        </div>

        <div className="cs-datepicker-footer">
          <button className="cs-datepicker-cancel-button" onClick={onClose}>{cancelText}</button>
          <button className="cs-datepicker-save-button" disabled={past} onClick={() => onSave(selected)}>{saveText}</button>
        </div>
      </div>
    </div>
  );

  // 画面全体モードの場合は document.body にポータルでレンダリング
  if (overlayFullScreen) {
    return ReactDOM.createPortal(modal, document.body);
  }
  return modal;
};
