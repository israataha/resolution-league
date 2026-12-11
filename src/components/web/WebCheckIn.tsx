import { Link } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { LocalImage } from '@/api/client';
import type { LeagueDetail, Mood, RoundDetail } from '@/api/contract';
import { Icon } from '@/components/icons/Icon';
import { AvatarStack } from '@/components/ui/Avatar';

const moods = [
  { value: 'onTrack', label: 'On track', icon: 'on-track' },
  { value: 'mixed', label: 'Mixed', icon: 'mixed' },
  { value: 'offTrack', label: 'Off track', icon: 'off-track' },
] as const;

type Props = {
  league: LeagueDetail;
  round: RoundDetail;
  mood: Mood | null;
  setMood: (mood: Mood) => void;
  link: string;
  setLink: (link: string) => void;
  text: string;
  setText: (text: string) => void;
  photos: LocalImage[];
  setPhotos: (photos: LocalImage[]) => void;
  error: string | null;
  progressInput: ReactNode;
  busy: boolean;
  ready: boolean;
  submit: () => void;
};

export function WebCheckIn({ league, round, mood, setMood, link, setLink, text, setText, photos, setPhotos, error, progressInput, busy, ready, submit }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const urls = useRef(new Set<string>());
  const [fileError, setFileError] = useState('');
  useEffect(() => {
    const created = urls.current;
    return () => { for (const url of created) URL.revokeObjectURL(url); };
  }, []);
  const formatDeadline = (value: string) => new Date(value).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const deadline = formatDeadline(round.checkinDueAt);
  function add(files: FileList) {
    const selected = Array.from(files);
    if (selected.some(file => !['image/jpeg', 'image/png'].includes(file.type))) {
      setFileError('Choose JPG or PNG images.');
      return;
    }
    setFileError(selected.length > 4 - photos.length ? 'You can attach up to four photos.' : '');
    const added = selected.slice(0, 4 - photos.length).map(file => {
      const uri = URL.createObjectURL(file);
      urls.current.add(uri);
      return { file, uri, name: file.name, type: file.type };
    });
    setPhotos([...photos, ...added]);
  }
  const goal = league.me.weeklyGoal!;
  return <main className="rl-checkin">
    <Link href={`/league/${league.id}`} asChild><a className="rl-back">‹　{league.name}</a></Link>
    <h1>Weekly check-in</h1><p className="rl-subtitle">{league.name} · week {round.n} of {round.of} · due {deadline}</p>
    <div className="rl-checkin-columns">
      <form className="rl-panel rl-proof" onSubmit={event => { event.preventDefault(); if (ready && !busy) submit(); }}>
        <div className="rl-goal-summary"><Icon name="goals-active" size={46} /><div><h2>{goal.text}</h2>{goal.parent && <span>Part of: {goal.parent.text}</span>}</div></div>
        {progressInput}
        <fieldset><legend>How did it go this week?</legend><div className="rl-moods">{moods.map(option =>
          <label key={option.value} className={mood === option.value ? 'selected' : ''}>
            <input type="radio" name="mood" checked={mood === option.value} onChange={() => setMood(option.value)} /><Icon name={option.icon} size={42} />{option.label}
          </label>)}</div></fieldset>
        <fieldset><legend>Proof (optional)</legend><div className="rl-evidence">
          <input type="file" ref={picker} hidden multiple accept="image/png,image/jpeg" onChange={event => { if (event.target.files) add(event.target.files); event.target.value = ''; }} />
          <button type="button" className="rl-drop" disabled={photos.length >= 4} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); add(event.dataTransfer.files); }} onClick={() => picker.current?.click()}>
            <Icon name="camera" size={30} />Drop a photo or click to upload<small>JPG or PNG</small>
          </button><label>Or add a link<input type="url" value={link} onChange={event => setLink(event.target.value)} placeholder="https://" /></label>
        </div>{fileError && <p role="alert">{fileError}</p>}
        {photos.length > 0 && <div className="rl-thumbs">{photos.map(photo =>
          <button type="button" key={photo.uri} aria-label={`Remove ${photo.name}`} onClick={() => { setPhotos(photos.filter(p => p !== photo)); URL.revokeObjectURL(photo.uri); urls.current.delete(photo.uri); }}><img src={photo.uri} alt={photo.name} /><span>×</span></button>
        )}</div>}</fieldset>
        <label className="rl-reflection">Reflection<textarea value={text} onChange={event => setText(event.target.value)} placeholder="A solid week: read on the train every morning…" /></label>
        {error && <p role="alert">{error}</p>}
        <div className="rl-buttons"><Link href={`/league/${league.id}`}>Cancel</Link><button disabled={!ready || busy}>{busy ? 'Checking in…' : 'Check in'}</button></div>
      </form>
      <aside className="rl-rail"><section className="rl-panel"><Icon name="medal" size={48} /><h2>What happens next</h2><p>Check-ins close {deadline}. Then everyone in the league ranks the week&apos;s check-ins 1st, 2nd and 3rd. Votes are due {formatDeadline(round.votingClosesAt)}.</p></section>
        <section className="rl-panel"><small>Already in</small><div><AvatarStack actors={league.members.filter(member => member.submitted).map(member => member.actor)} /><span>{league.submittedCount} of {league.members.length}</span></div></section>
      </aside>
    </div>
  </main>;
}
