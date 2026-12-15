-- Vokaboom: Tabelle und Zugriffsregeln für gespeicherte Vokabelportionen
-- In Supabase unter «SQL Editor» einfügen und auf «Run» klicken. Mehrmals ausführen schadet nicht.
-- Funktioniert in einem eigenen Projekt und auch im SmartSlots-Projekt (eigene Tabelle, nichts wird überschrieben).

create table if not exists public.vokabelwelt_sets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  set_id text not null check (char_length(set_id) between 1 and 40),
  name text not null default '' check (char_length(name) <= 200),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 3000000),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, set_id)
);

-- Nur angemeldete Personen, und jede nur mit ihren eigenen Portionen
alter table public.vokabelwelt_sets enable row level security;
revoke all on public.vokabelwelt_sets from anon;
grant select, insert, update, delete on public.vokabelwelt_sets to authenticated;

drop policy if exists "vokabelwelt lesen" on public.vokabelwelt_sets;
drop policy if exists "vokabelwelt erstellen" on public.vokabelwelt_sets;
drop policy if exists "vokabelwelt ändern" on public.vokabelwelt_sets;
drop policy if exists "vokabelwelt löschen" on public.vokabelwelt_sets;
create policy "vokabelwelt lesen" on public.vokabelwelt_sets for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "vokabelwelt erstellen" on public.vokabelwelt_sets for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "vokabelwelt ändern" on public.vokabelwelt_sets for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "vokabelwelt löschen" on public.vokabelwelt_sets for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Bei jeder Änderung: Zeit festhalten; ändern sich die Daten, zählt «version» hoch.
create or replace function public.vokabelwelt_sets_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.user_id := old.user_id;
  new.set_id := old.set_id;
  new.created_at := old.created_at;
  if new.data is distinct from old.data then
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  return new;
end;
$$;

drop trigger if exists vokabelwelt_sets_touch on public.vokabelwelt_sets;
create trigger vokabelwelt_sets_touch before update on public.vokabelwelt_sets
  for each row execute function public.vokabelwelt_sets_touch();

-- ---------------------------------------------------------------------------
-- Portionen von anderen finden: öffentliche Kopien der Portionen, die ihr Besitzer
-- im Teilen-Fenster „In der Suche zeigen“ freigibt. Nur Name, Vokabeln und Bildauswahl
-- (keine eigenen Fotos, kein Übungsstand). Lesen darf jede Person, auch ohne Konto;
-- schreiben und löschen nur der Besitzer. Wer die Portion besitzt, sehen Fremde nicht.

create table if not exists public.vokabelwelt_public (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  set_id text not null check (char_length(set_id) between 1 and 40),
  name text not null check (char_length(name) between 1 and 200),
  words jsonb not null check (jsonb_typeof(words) = 'array' and jsonb_array_length(words) between 1 and 400 and octet_length(words::text) <= 200000),
  word_count integer generated always as (jsonb_array_length(words)) stored,
  search text not null default '' check (char_length(search) <= 20000),
  pic_style text not null default 'picto' check (pic_style in ('picto', 'clipart', 'emoji')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, set_id)
);
create index if not exists vokabelwelt_public_updated on public.vokabelwelt_public (updated_at desc);

-- Sprache der Portion (Englisch oder Französisch)
alter table public.vokabelwelt_public add column if not exists lang text not null default 'en' check (lang in ('en', 'fr'));

alter table public.vokabelwelt_public enable row level security;
revoke all on public.vokabelwelt_public from anon, authenticated;
-- Lesen: alle Spalten außer dem Besitzer
grant select (set_id, name, words, word_count, search, pic_style, lang, created_at, updated_at) on public.vokabelwelt_public to anon, authenticated;
-- Der Besitzer braucht seine eigene Spalte zum Speichern
grant select (user_id) on public.vokabelwelt_public to authenticated;
grant insert, update, delete on public.vokabelwelt_public to authenticated;

drop policy if exists "suche lesen" on public.vokabelwelt_public;
drop policy if exists "suche erstellen" on public.vokabelwelt_public;
drop policy if exists "suche ändern" on public.vokabelwelt_public;
drop policy if exists "suche löschen" on public.vokabelwelt_public;
create policy "suche lesen" on public.vokabelwelt_public for select to anon, authenticated using (true);
create policy "suche erstellen" on public.vokabelwelt_public for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "suche ändern" on public.vokabelwelt_public for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "suche löschen" on public.vokabelwelt_public for delete to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.vokabelwelt_public_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.user_id := old.user_id;
  new.set_id := old.set_id;
  new.created_at := old.created_at;
  return new;
end;
$$;
drop trigger if exists vokabelwelt_public_touch on public.vokabelwelt_public;
create trigger vokabelwelt_public_touch before update on public.vokabelwelt_public
  for each row execute function public.vokabelwelt_public_touch();

-- ---------------------------------------------------------------------------
-- Bibliothek: Fach (Sprache) → Lehrmittel → Schuljahr → Unit → Portion.
-- Lehrmittel und Units legen Lehrpersonen selbst an. Gleiche Namen (auch anders geschrieben:
-- gross/klein, Leerzeichen, Akzente, Satzzeichen) gibt es nur einmal – die Datenbank lehnt Doppelte ab.

create or replace function public.vokaboom_lib_key(t text)
returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(translate(lower(coalesce(t, '')), 'àáâãäåçèéêëìíîïñòóôõöùúûüýÿœæß', 'aaaaaaceeeeiiiinooooouuuuyyoas'), '[^a-z0-9]', '', 'g');
$$;

create table if not exists public.vokaboom_lib_lehrmittel (
  id uuid primary key default gen_random_uuid(),
  lang text not null check (lang in ('en', 'fr')),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  key text generated always as (public.vokaboom_lib_key(name)) stored,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (char_length(public.vokaboom_lib_key(name)) >= 2)
);
create unique index if not exists vokaboom_lib_lehrmittel_key on public.vokaboom_lib_lehrmittel (lang, key);

-- Schuljahr: 3 bis 9 (Fremdsprachen 3. bis 9. Klasse)
create table if not exists public.vokaboom_lib_units (
  id uuid primary key default gen_random_uuid(),
  lehrmittel_id uuid not null references public.vokaboom_lib_lehrmittel (id) on delete cascade,
  grade smallint not null check (grade between 3 and 9),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  key text generated always as (public.vokaboom_lib_key(name)) stored,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (char_length(public.vokaboom_lib_key(name)) >= 1)
);
create unique index if not exists vokaboom_lib_units_key on public.vokaboom_lib_units (lehrmittel_id, grade, key);
-- früher waren 1.–10. Schuljahr möglich: auf 3.–9. Klasse beschränken (Portionen solcher Units werden „noch nicht eingeordnet“)
delete from public.vokaboom_lib_units where grade not between 3 and 9;
alter table public.vokaboom_lib_units drop constraint if exists vokaboom_lib_units_grade_check;
alter table public.vokaboom_lib_units add constraint vokaboom_lib_units_grade_check check (grade between 3 and 9);

alter table public.vokaboom_lib_lehrmittel enable row level security;
alter table public.vokaboom_lib_units enable row level security;
revoke all on public.vokaboom_lib_lehrmittel, public.vokaboom_lib_units from anon, authenticated;
grant select (id, lang, name, key, created_at) on public.vokaboom_lib_lehrmittel to anon, authenticated;
grant select (id, lehrmittel_id, grade, name, key, created_at) on public.vokaboom_lib_units to anon, authenticated;
grant insert (lang, name) on public.vokaboom_lib_lehrmittel to authenticated;
grant insert (lehrmittel_id, grade, name) on public.vokaboom_lib_units to authenticated;
drop policy if exists "bibliothek lesen" on public.vokaboom_lib_lehrmittel;
drop policy if exists "bibliothek anlegen" on public.vokaboom_lib_lehrmittel;
drop policy if exists "bibliothek lesen" on public.vokaboom_lib_units;
drop policy if exists "bibliothek anlegen" on public.vokaboom_lib_units;
create policy "bibliothek lesen" on public.vokaboom_lib_lehrmittel for select to anon, authenticated using (true);
create policy "bibliothek anlegen" on public.vokaboom_lib_lehrmittel for insert to authenticated with check ((select auth.uid()) = created_by);
create policy "bibliothek lesen" on public.vokaboom_lib_units for select to anon, authenticated using (true);
create policy "bibliothek anlegen" on public.vokaboom_lib_units for insert to authenticated with check ((select auth.uid()) = created_by);

-- Portion einer Unit zuordnen (leer = noch nicht eingeordnet)
alter table public.vokabelwelt_public add column if not exists unit_id uuid references public.vokaboom_lib_units (id) on delete set null;
create index if not exists vokabelwelt_public_unit on public.vokabelwelt_public (unit_id);
grant select (unit_id) on public.vokabelwelt_public to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Klassen und Kinder-Logins
-- Die Lehrperson legt Klassen an, trägt Vorname + ersten Buchstaben des Nachnamens ein
-- und gibt Portionen frei. Kinder melden sich mit Benutzername (z. B. Baum34) und drei
-- Bildern an – ohne E-Mail und ohne Supabase-Konto. Alles, was Kinder tun, läuft über die
-- Funktionen unten (security definer) und prüft dort den Anmelde-Schlüssel.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.vokaboom_classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  set_ids text[] not null default '{}' check (cardinality(set_ids) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists vokaboom_classes_teacher on public.vokaboom_classes (teacher_id);
-- Ausnahmen für einzelne Kinder: {"<Kind-ID>": {"h": [Portionen, die das Kind nicht sieht], "g": {"<Portion>": [ausgeschaltete Spiele]}}}
alter table public.vokaboom_classes add column if not exists rules jsonb not null default '{}';
-- Einstellungen der Klasse, z. B. {"review": "type"} (Wiederholen: eintippen) oder {"review": "choice"} (auswählen)
alter table public.vokaboom_classes add column if not exists settings jsonb not null default '{}';
alter table public.vokaboom_classes drop constraint if exists vokaboom_classes_settings_check;
alter table public.vokaboom_classes add constraint vokaboom_classes_settings_check
  check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 30000); -- inkl. Spielsperren pro Kind
alter table public.vokaboom_classes drop constraint if exists vokaboom_classes_rules_check;
alter table public.vokaboom_classes add constraint vokaboom_classes_rules_check
  check (jsonb_typeof(rules) = 'object' and octet_length(rules::text) <= 200000);

create table if not exists public.vokaboom_students (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.vokaboom_classes (id) on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 40),
  last_initial text not null default '' check (char_length(last_initial) <= 1),
  username text not null unique check (username ~ '^[a-z]+[0-9]{2,4}$'),
  pics text not null check (pics ~ '^([0-9]|1[01]),([0-9]|1[01]),([0-9]|1[01])$'),
  created_at timestamptz not null default now()
);
create index if not exists vokaboom_students_class on public.vokaboom_students (class_id);

-- Passwort zum Eintippen (Alternative zu den Bildern), von der Plattform erzeugt: ein Wort und eine Zahl, z. B. „teich23“
-- (andere Wörter als bei den Benutzernamen). Jedes Kind hat beides: Bilder und Passwort. Was aufs Kärtchen kommt,
-- wählt die Lehrperson.
create or replace function public.vokaboom_new_pw()
returns text
language sql volatile set search_path = '' as $$
  select (array['teich', 'wiese', 'wald', 'bach', 'see', 'hafen', 'garten', 'turm', 'strand', 'stein', 'regen', 'schnee', 'nebel', 'wind', 'blatt', 'nest', 'feder', 'kerze', 'lampe', 'tisch', 'stuhl', 'fenster', 'dach', 'zelt', 'kiste', 'korb', 'glocke', 'ring', 'perle', 'mantel', 'schal', 'socke', 'kappe', 'brille', 'pinsel', 'farbe', 'papier', 'karte', 'nudel', 'suppe', 'honig', 'butter', 'zucker', 'kakao', 'tomate', 'gurke', 'karotte', 'mais', 'nuss', 'beere', 'traube', 'zitrone', 'orange', 'flocke', 'welle', 'sonnenhut', 'kugel', 'besen', 'leiter', 'koffer'])[1 + floor(random() * 60)::integer]
    || (10 + floor(random() * 90)::integer)::text;
$$;
-- Eingabe prüfen: Gross/klein, Leerzeichen, Bindestriche und ä/ö/ü (statt ae/oe/ue) spielen keine Rolle
create or replace function public.vokaboom_pw_norm(t text)
returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(replace(replace(replace(replace(lower(coalesce(t, '')), 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss'), '[^a-z0-9]', '', 'g');
$$;
create or replace function public.vokaboom_pw_ok(p_pw text, p_input text)
returns boolean
language sql immutable set search_path = '' as $$
  select p_pw is not null and p_input is not null and length(p_input) <= 80
    and length(public.vokaboom_pw_norm(p_pw)) >= 4 and public.vokaboom_pw_norm(p_pw) = public.vokaboom_pw_norm(p_input);
$$;
-- Klassenpasswort: eines für alle Kinder der Klasse, von der Lehrperson festgelegt (leer = keines)
alter table public.vokaboom_classes add column if not exists class_pw text;
alter table public.vokaboom_classes drop constraint if exists vokaboom_classes_class_pw_check;
alter table public.vokaboom_classes add constraint vokaboom_classes_class_pw_check
  check (class_pw is null or (char_length(class_pw) <= 40 and length(public.vokaboom_pw_norm(class_pw)) >= 4));
alter table public.vokaboom_students add column if not exists pw text;
alter table public.vokaboom_students drop constraint if exists vokaboom_students_pw_check;
-- einfache Passwörter: frühere lange Passwörter („blau-tiger-47“) einmalig durch kurze ersetzen.
-- Das alte Passwort bleibt in pw_prev gültig (gedruckte Kärtchen), bis die Lehrperson „neues Passwort“ wählt.
alter table public.vokaboom_students add column if not exists pw_prev text check (pw_prev is null or char_length(pw_prev) <= 40);
update public.vokaboom_students set pw_prev = case when pw like '%-%' then pw else pw_prev end, pw = public.vokaboom_new_pw()
  where pw is null or pw like '%-%';
alter table public.vokaboom_students alter column pw set default public.vokaboom_new_pw();
alter table public.vokaboom_students alter column pw set not null;
alter table public.vokaboom_students add constraint vokaboom_students_pw_check check (pw ~ '^[a-z]{3,12}[0-9]{2}$');

-- Jeder Benutzername wird nur einmal vergeben, auch wenn das Kind später gelöscht wird
create table if not exists public.vokaboom_usernames (username text primary key);

create table if not exists public.vokaboom_sessions (
  token uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.vokaboom_students (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create index if not exists vokaboom_sessions_student on public.vokaboom_sessions (student_id);

create table if not exists public.vokaboom_progress (
  student_id uuid not null references public.vokaboom_students (id) on delete cascade,
  set_id text not null check (char_length(set_id) between 1 and 40),
  data jsonb not null default '{}' check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 300000),
  updated_at timestamptz not null default now(),
  primary key (student_id, set_id)
);

create table if not exists public.vokaboom_login_fails (
  username text primary key,
  fails integer not null default 0,
  last_at timestamptz not null default now()
);

-- Zugriffsregeln: Die Lehrperson sieht nur ihre eigenen Klassen, Kinder und deren Übungsstand.
-- Weitere Lehrpersonen einer Klasse (eingeladen von der Hauptlehrperson, der die Klasse gehört).
-- Nie: die Klasse löschen, Lehrpersonen einladen oder entfernen. Den Rest legt die Hauptlehrperson pro Lehrperson fest (perms).
create table if not exists public.vokaboom_class_teachers (
  class_id uuid not null references public.vokaboom_classes (id) on delete cascade,
  teacher_id uuid not null references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (class_id, teacher_id)
);
create index if not exists vokaboom_class_teachers_teacher on public.vokaboom_class_teachers (teacher_id);
-- Rechte (gleich in Teilmal): kids = Kinder hinzufügen, del = Kinder löschen, logins = neue Bilder und Passwörter
-- (auch Klassenpasswort), settings = Portionen, Spielsperren, Wiederholen, Name der Klasse.
-- Fehlt ein Recht in perms, gilt der Standard: alles ausser Kinder löschen.
alter table public.vokaboom_class_teachers add column if not exists perms jsonb not null default '{}'::jsonb;
-- Einladungen: Der Link (token) gilt 30 Tage und nur für das Konto mit genau dieser E-Mail-Adresse.
create table if not exists public.vokaboom_class_invites (
  token uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.vokaboom_classes (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 200),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null
);
create index if not exists vokaboom_class_invites_class on public.vokaboom_class_invites (class_id);
-- Einladung gilt auch für die verbundene Klasse im anderen Tool (Teilmal), wenn es eine gibt
alter table public.vokaboom_class_invites add column if not exists both_tools boolean not null default false;
-- Einladung direkt per E-Mail verschickt (Supabase-Funktion „invite-mail“): wann zuletzt, wie oft
alter table public.vokaboom_class_invites add column if not exists mailed_at timestamptz;
alter table public.vokaboom_class_invites add column if not exists mail_n integer not null default 0;
alter table public.vokaboom_class_teachers enable row level security; -- keine Policies: nur über die Funktionen unten
alter table public.vokaboom_class_invites enable row level security;  -- keine Policies: nur über die Funktionen unten
revoke all on public.vokaboom_class_teachers, public.vokaboom_class_invites from anon, authenticated;

-- Darf die angemeldete Lehrperson mit dieser Klasse arbeiten? (ihr gehört die Klasse, oder sie wurde eingeladen)
create or replace function public.vokaboom_class_can(p_class uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vokaboom_classes c where c.id = p_class and c.teacher_id = (select auth.uid()))
      or exists (select 1 from public.vokaboom_class_teachers t where t.class_id = p_class and t.teacher_id = (select auth.uid()));
$$;
revoke execute on function public.vokaboom_class_can(uuid) from public, anon;
grant execute on function public.vokaboom_class_can(uuid) to authenticated;

-- Darf die angemeldete Lehrperson das in dieser Klasse? (Hauptlehrperson: alles; weitere Lehrpersonen: laut perms)
create or replace function public.vokaboom_class_may(p_class uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vokaboom_classes c where c.id = p_class and c.teacher_id = (select auth.uid()))
      or exists (select 1 from public.vokaboom_class_teachers t where t.class_id = p_class and t.teacher_id = (select auth.uid())
        and case when jsonb_typeof(t.perms -> p_perm) = 'boolean' then (t.perms ->> p_perm)::boolean else p_perm <> 'del' end);
$$;
revoke execute on function public.vokaboom_class_may(uuid, text) from public, anon;
grant execute on function public.vokaboom_class_may(uuid, text) to authenticated;

alter table public.vokaboom_classes enable row level security;
alter table public.vokaboom_students enable row level security;
alter table public.vokaboom_usernames enable row level security;
alter table public.vokaboom_sessions enable row level security;
alter table public.vokaboom_progress enable row level security;
alter table public.vokaboom_login_fails enable row level security;

revoke all on public.vokaboom_classes, public.vokaboom_students, public.vokaboom_usernames,
  public.vokaboom_sessions, public.vokaboom_progress, public.vokaboom_login_fails from anon, authenticated;
grant select, insert, delete on public.vokaboom_classes to authenticated;
grant update (name, set_ids, rules, class_pw, settings) on public.vokaboom_classes to authenticated;
grant select, delete on public.vokaboom_students to authenticated;
grant update (first_name, last_initial, pics, pw, pw_prev) on public.vokaboom_students to authenticated;
grant select on public.vokaboom_progress to authenticated;

drop policy if exists "klassen eigene" on public.vokaboom_classes;
drop policy if exists "klassen lesen" on public.vokaboom_classes;
drop policy if exists "klassen anlegen" on public.vokaboom_classes;
drop policy if exists "klassen ändern" on public.vokaboom_classes;
drop policy if exists "klassen löschen" on public.vokaboom_classes;
-- lesen und ändern: eigene Klassen und Klassen, zu denen man eingeladen wurde; anlegen und löschen: nur eigene
create policy "klassen lesen" on public.vokaboom_classes for select to authenticated
  using ((select auth.uid()) = teacher_id or public.vokaboom_class_can(id));
create policy "klassen anlegen" on public.vokaboom_classes for insert to authenticated
  with check ((select auth.uid()) = teacher_id);
create policy "klassen ändern" on public.vokaboom_classes for update to authenticated
  using ((select auth.uid()) = teacher_id or public.vokaboom_class_can(id))
  with check ((select auth.uid()) = teacher_id or public.vokaboom_class_can(id));
create policy "klassen löschen" on public.vokaboom_classes for delete to authenticated
  using ((select auth.uid()) = teacher_id);

drop policy if exists "kinder lesen" on public.vokaboom_students;
drop policy if exists "kinder ändern" on public.vokaboom_students;
drop policy if exists "kinder löschen" on public.vokaboom_students;
create policy "kinder lesen" on public.vokaboom_students for select to authenticated
  using (public.vokaboom_class_can(class_id));
create policy "kinder ändern" on public.vokaboom_students for update to authenticated
  using (public.vokaboom_class_can(class_id)) with check (public.vokaboom_class_can(class_id));
create policy "kinder löschen" on public.vokaboom_students for delete to authenticated
  using (public.vokaboom_class_can(class_id));
-- Löschen nur mit Recht «del» – als Fehlermeldung, damit die App nicht meint, es sei gelöscht
create or replace function public.vokaboom_students_del_guard()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and not public.vokaboom_class_may(old.class_id, 'del') then
    raise exception 'not_allowed_del' using errcode = '42501';
  end if;
  return old;
end;
$$;
drop trigger if exists vokaboom_students_del_guard on public.vokaboom_students;
create trigger vokaboom_students_del_guard before delete on public.vokaboom_students
  for each row execute function public.vokaboom_students_del_guard();

-- Ändern direkt aus der App: prüft die Rechte der weiteren Lehrpersonen (Funktionen auf dem Server prüfen selbst)
create or replace function public.vokaboom_students_guard()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if (to_jsonb(new) -> 'pics', to_jsonb(new) -> 'pw', to_jsonb(new) -> 'pw_prev') is distinct from (to_jsonb(old) -> 'pics', to_jsonb(old) -> 'pw', to_jsonb(old) -> 'pw_prev')
      and not public.vokaboom_class_may(old.class_id, 'logins') then
    raise exception 'not_allowed_logins' using errcode = '42501';
  end if;
  if (new.first_name, new.last_initial) is distinct from (old.first_name, old.last_initial) and not public.vokaboom_class_may(old.class_id, 'kids') then
    raise exception 'not_allowed_kids' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists vokaboom_students_guard on public.vokaboom_students;
create trigger vokaboom_students_guard before update on public.vokaboom_students
  for each row execute function public.vokaboom_students_guard();

create or replace function public.vokaboom_classes_guard()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if to_jsonb(new) -> 'class_pw' is distinct from to_jsonb(old) -> 'class_pw' and not public.vokaboom_class_may(old.id, 'logins') then
    raise exception 'not_allowed_logins' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'class_pw') is distinct from (to_jsonb(old) - 'class_pw') and not public.vokaboom_class_may(old.id, 'settings') then
    raise exception 'not_allowed_settings' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists vokaboom_classes_guard on public.vokaboom_classes;
create trigger vokaboom_classes_guard before update on public.vokaboom_classes
  for each row execute function public.vokaboom_classes_guard();

drop policy if exists "übungsstand lesen" on public.vokaboom_progress;
create policy "übungsstand lesen" on public.vokaboom_progress for select to authenticated
  using (exists (select 1 from public.vokaboom_students s where s.id = student_id and public.vokaboom_class_can(s.class_id)));

-- Hilfe: Passwort eines Kindes prüfen – eigenes, früheres oder Klassenpasswort (auch für Teilmal)
create or replace function public.vokaboom_kid_pw_ok(p_vid uuid, p_input text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select public.vokaboom_pw_ok(s.pw, p_input) or public.vokaboom_pw_ok(s.pw_prev, p_input)
      or public.vokaboom_pw_ok(c.class_pw, p_input)
    from public.vokaboom_students s join public.vokaboom_classes c on c.id = s.class_id where s.id = p_vid), false);
$$;
revoke execute on function public.vokaboom_kid_pw_ok(uuid, text) from public, anon, authenticated;

-- Lehrperson: Kinder hinzufügen. Erzeugt eindeutige Benutzernamen und ein Bilder-Passwort.
-- p_students: [{"first": "Lena", "initial": "M"}, …]
create or replace function public.vokaboom_add_students(p_class uuid, p_students jsonb)
returns setof public.vokaboom_students
language plpgsql security definer set search_path = '' as $$
declare
  words text[] := array['baum', 'sonne', 'mond', 'stern', 'fisch', 'katze', 'hund', 'apfel', 'blume', 'wolke', 'pilz', 'vogel', 'fuchs', 'igel', 'frosch', 'biene', 'ball', 'boot', 'haus', 'herz', 'drache', 'pferd', 'maus', 'eule', 'wal', 'hase', 'kuh', 'panda', 'tiger', 'zebra', 'rakete', 'zug', 'auto', 'kirsche', 'birne', 'banane', 'keks', 'pizza', 'torte', 'krone', 'schiff', 'blitz', 'feuer', 'berg', 'insel', 'muschel', 'schnecke', 'raupe', 'kaktus', 'palme', 'ballon', 'gitarre', 'trommel', 'buch', 'stift', 'uhr', 'schuh', 'hut'];
  s jsonb; u text; tries integer; p text; fname text;
begin
  if not public.vokaboom_class_may(p_class, 'kids') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_students) <> 'array' or jsonb_array_length(p_students) > 60 then
    raise exception 'too_many' using errcode = '22023';
  end if;
  if (select count(*) from public.vokaboom_students st where st.class_id = p_class) + jsonb_array_length(p_students) > 60 then
    raise exception 'class_full' using errcode = '22023';
  end if;
  for s in select * from jsonb_array_elements(p_students) loop
    fname := left(btrim(coalesce(s->>'first', '')), 40);
    continue when fname = '';
    tries := 0;
    loop
      tries := tries + 1;
      u := words[1 + floor(random() * array_length(words, 1))::integer]
        || (case when tries <= 40 then 10 + floor(random() * 90)::integer
                 when tries <= 120 then 100 + floor(random() * 900)::integer
                 else 1000 + floor(random() * 9000)::integer end)::text;
      exit when not exists (select 1 from public.vokaboom_usernames x where x.username = u);
      if tries > 400 then raise exception 'no_username'; end if;
    end loop;
    insert into public.vokaboom_usernames (username) values (u);
    select string_agg(x::text, ',' order by r) into p
      from (select x, random() as r from generate_series(0, 11) as x order by random() limit 3) t;
    return query insert into public.vokaboom_students (class_id, first_name, last_initial, username, pics)
      values (p_class, fname, upper(left(btrim(coalesce(s->>'initial', '')), 1)), u, p)
      returning *;
  end loop;
end;
$$;

-- Kind: anmelden (p_pics: Bilder oder Passwort). Liefert einen Anmelde-Schlüssel oder null (falsch). Nach 8 Fehlversuchen 5 Minuten Pause.
create or replace function public.vokaboom_student_login(p_username text, p_pics text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  st public.vokaboom_students; f public.vokaboom_login_fails; tok uuid;
begin
  p_username := lower(btrim(coalesce(p_username, '')));
  select * into f from public.vokaboom_login_fails x where x.username = p_username;
  if found and f.fails >= 8 and f.last_at > now() - interval '5 minutes' then
    raise exception 'too_many_attempts' using errcode = 'P0001';
  end if;
  select * into st from public.vokaboom_students x where x.username = p_username;
  -- richtig: die 3 Bilder („3,7,11“), das eigene Passwort („teich23“, auch das frühere) oder das Klassenpasswort
  if not found or (st.pics is distinct from p_pics and not public.vokaboom_kid_pw_ok(st.id, p_pics)) then
    insert into public.vokaboom_login_fails as lf (username, fails, last_at) values (p_username, 1, now())
      on conflict (username) do update set
        fails = case when lf.last_at < now() - interval '5 minutes' then 1 else lf.fails + 1 end,
        last_at = now();
    return null;
  end if;
  delete from public.vokaboom_login_fails x where x.username = p_username;
  delete from public.vokaboom_sessions x where x.student_id = st.id and x.last_seen < now() - interval '180 days';
  insert into public.vokaboom_sessions (student_id) values (st.id) returning token into tok;
  return jsonb_build_object('token', tok);
end;
$$;

-- Kind: Daten holen (freigegebene Portionen ohne Übungsstand der Lehrperson + eigener Übungsstand)
create or replace function public.vokaboom_student_data(p_token uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  st public.vokaboom_students; cl public.vokaboom_classes; mine jsonb;
begin
  select s.* into st from public.vokaboom_sessions x join public.vokaboom_students s on s.id = x.student_id where x.token = p_token;
  if not found then raise exception 'session_invalid' using errcode = 'P0001'; end if;
  update public.vokaboom_sessions set last_seen = now() where token = p_token;
  select * into cl from public.vokaboom_classes c where c.id = st.class_id;
  mine := coalesce(cl.rules -> st.id::text, '{}'::jsonb); -- Ausnahmen nur für dieses Kind
  return jsonb_build_object(
    'student', jsonb_build_object('first', st.first_name, 'initial', st.last_initial, 'username', st.username),
    'class', jsonb_build_object('name', cl.name, 'settings', cl.settings),
    'sets', coalesce((select jsonb_agg(jsonb_build_object('set_id', v.set_id, 'data', v.data - 'progress') order by array_position(cl.set_ids, v.set_id))
      from public.vokabelwelt_sets v
      where (v.user_id = cl.teacher_id or v.user_id in (select t.teacher_id from public.vokaboom_class_teachers t where t.class_id = cl.id))
        and v.set_id = any (cl.set_ids)
        and not coalesce(mine -> 'h', '[]'::jsonb) ? v.set_id), '[]'::jsonb),
    'games_off', case when jsonb_typeof(mine -> 'g') = 'object' then mine -> 'g' else '{}'::jsonb end,
    'progress', coalesce((select jsonb_agg(jsonb_build_object('set_id', p.set_id, 'data', p.data))
      from public.vokaboom_progress p where p.student_id = st.id), '[]'::jsonb)
  );
end;
$$;

-- =============================================================================================
-- Klasse mit weiteren Lehrpersonen teilen
-- =============================================================================================
-- Einladung anlegen (nur die Lehrperson, der die Klasse gehört). Liefert den Schlüssel für den Einladungslink.
drop function if exists public.vokaboom_invite_create(uuid, text);
create or replace function public.vokaboom_invite_create(p_class uuid, p_email text, p_both boolean default false)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare em text := lower(btrim(coalesce(p_email, ''))); tok uuid; mine text;
begin
  if not exists (select 1 from public.vokaboom_classes c where c.id = p_class and c.teacher_id = auth.uid()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(em) > 200 then raise exception 'bad_email' using errcode = 'P0001'; end if;
  select lower(u.email) into mine from auth.users u where u.id = auth.uid();
  if em = mine then raise exception 'own_email' using errcode = 'P0001'; end if;
  if exists (select 1 from public.vokaboom_class_teachers t join auth.users u on u.id = t.teacher_id where t.class_id = p_class and lower(u.email) = em) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;
  delete from public.vokaboom_class_invites i where i.class_id = p_class and i.accepted_at is null and i.created_at < now() - interval '30 days';
  select i.token into tok from public.vokaboom_class_invites i where i.class_id = p_class and i.email = em and i.accepted_at is null;
  if tok is not null then
    update public.vokaboom_class_invites set both_tools = coalesce(p_both, false) where token = tok;
    return tok;
  end if;
  if (select count(*) from public.vokaboom_class_invites i where i.class_id = p_class and i.accepted_at is null) >= 10 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  insert into public.vokaboom_class_invites (class_id, email, created_by, both_tools) values (p_class, em, auth.uid(), coalesce(p_both, false)) returning token into tok;
  return tok;
end;
$$;

-- Einladung ansehen (wer den Link hat): Name der Klasse und für welche E-Mail-Adresse sie gilt
create or replace function public.vokaboom_invite_info(p_token uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('class', c.name, 'email', i.email, 'both', i.both_tools,
      'state', case when i.accepted_at is not null then 'used' when i.created_at < now() - interval '30 days' then 'expired' else 'open' end)
    from public.vokaboom_class_invites i join public.vokaboom_classes c on c.id = i.class_id where i.token = p_token;
$$;

-- Einladung annehmen: nur angemeldet und nur mit dem Konto, an dessen E-Mail-Adresse die Einladung ging
create or replace function public.vokaboom_invite_accept(p_token uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv public.vokaboom_class_invites; cl public.vokaboom_classes; mine text; n integer := 0;
begin
  if auth.uid() is null then raise exception 'login' using errcode = '42501'; end if;
  select * into inv from public.vokaboom_class_invites i where i.token = p_token;
  if not found then raise exception 'invite_unknown' using errcode = 'P0001'; end if;
  select * into cl from public.vokaboom_classes c where c.id = inv.class_id;
  if cl.teacher_id = auth.uid() or exists (select 1 from public.vokaboom_class_teachers t where t.class_id = cl.id and t.teacher_id = auth.uid()) then
    return jsonb_build_object('class_id', cl.id, 'name', cl.name, 'already', true);
  end if;
  if inv.accepted_at is not null then raise exception 'invite_used' using errcode = 'P0001'; end if;
  if inv.created_at < now() - interval '30 days' then raise exception 'invite_expired' using errcode = 'P0001'; end if;
  select lower(u.email) into mine from auth.users u where u.id = auth.uid();
  if mine is distinct from inv.email then raise exception 'wrong_email' using errcode = 'P0001'; end if;
  insert into public.vokaboom_class_teachers (class_id, teacher_id) values (cl.id, auth.uid()) on conflict do nothing;
  update public.vokaboom_class_invites set accepted_at = now(), accepted_by = auth.uid() where token = p_token;
  -- auch für die verbundene Teilmal-Klasse derselben Lehrperson (wenn so eingeladen und Teilmal eingerichtet ist)
  if inv.both_tools and to_regclass('public.einmaleins_class_teachers') is not null then
    execute 'insert into public.einmaleins_class_teachers (class_id, teacher_id)
      select c.id, $2 from public.einmaleins_classes c where c.vokaboom_class = $1 and c.teacher_id = $3 on conflict do nothing'
      using cl.id, auth.uid(), cl.teacher_id;
    get diagnostics n = row_count;
  end if;
  return jsonb_build_object('class_id', cl.id, 'name', cl.name, 'already', false, 'other', n > 0);
end;
$$;

-- Wer arbeitet mit dieser Klasse? (für alle Lehrpersonen der Klasse; die Einladungslinks sieht nur, wem die Klasse gehört)
create or replace function public.vokaboom_class_team(p_class uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cl public.vokaboom_classes; own boolean;
begin
  if not public.vokaboom_class_can(p_class) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into cl from public.vokaboom_classes c where c.id = p_class;
  own := cl.teacher_id = auth.uid();
  return jsonb_build_object(
    'owner', (select jsonb_build_object('email', u.email, 'me', u.id = auth.uid()) from auth.users u where u.id = cl.teacher_id),
    'mine', own,
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('id', t.teacher_id, 'email', u.email, 'me', t.teacher_id = auth.uid(), 'perms', t.perms) order by t.added_at)
      from public.vokaboom_class_teachers t join auth.users u on u.id = t.teacher_id where t.class_id = p_class), '[]'::jsonb),
    'invites', case when own then coalesce((select jsonb_agg(jsonb_build_object('email', i.email, 'token', i.token, 'at', i.created_at) order by i.created_at)
      from public.vokaboom_class_invites i where i.class_id = p_class and i.accepted_at is null and i.created_at > now() - interval '30 days'), '[]'::jsonb) else '[]'::jsonb end);
end;
$$;

-- Lehrperson aus der Klasse entfernen (wem die Klasse gehört) oder die Klasse selbst verlassen
create or replace function public.vokaboom_team_remove(p_class uuid, p_teacher uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (p_teacher = auth.uid() or exists (select 1 from public.vokaboom_classes c where c.id = p_class and c.teacher_id = auth.uid())) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from public.vokaboom_class_teachers t where t.class_id = p_class and t.teacher_id = p_teacher;
end;
$$;

-- Rechte einer weiteren Lehrperson festlegen (nur die Hauptlehrperson). Gilt auch in der verbundenen Teilmal-Klasse.
create or replace function public.vokaboom_team_perms(p_class uuid, p_teacher uuid, p_perms jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare clean jsonb := '{}'::jsonb; k text;
begin
  if not exists (select 1 from public.vokaboom_classes c where c.id = p_class and c.teacher_id = auth.uid()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  foreach k in array array['kids', 'del', 'logins', 'settings'] loop
    if jsonb_typeof(p_perms -> k) = 'boolean' then clean := clean || jsonb_build_object(k, p_perms -> k); end if;
  end loop;
  update public.vokaboom_class_teachers t set perms = clean where t.class_id = p_class and t.teacher_id = p_teacher;
  if not found then raise exception 'not_member' using errcode = 'P0001'; end if;
  if to_regclass('public.einmaleins_class_teachers') is not null then
    begin
      execute 'update public.einmaleins_class_teachers t set perms = $1 from public.einmaleins_classes c
        where c.id = t.class_id and c.vokaboom_class = $2 and c.teacher_id = $3 and t.teacher_id = $4'
        using clean, p_class, auth.uid(), p_teacher;
    exception when others then null; -- Teilmal kennt noch keine Rechte
    end;
  end if;
  return clean;
end;
$$;

-- Meine Rechte in den Klassen, in denen ich weitere Lehrperson bin: { "<Klasse>": { … } }
create or replace function public.vokaboom_my_perms()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.class_id, t.perms), '{}'::jsonb) from public.vokaboom_class_teachers t where t.teacher_id = (select auth.uid());
$$;

-- Offene Einladung zurückziehen (wem die Klasse gehört)
create or replace function public.vokaboom_invite_delete(p_token uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.vokaboom_class_invites i using public.vokaboom_classes c
    where i.token = p_token and c.id = i.class_id and c.teacher_id = auth.uid() and i.accepted_at is null;
end;
$$;

-- Portionen ANDERER Lehrpersonen, die in meinen Klassen freigegeben sind (zum Ansehen in der Übersicht; ohne Übungsstand).
-- Bewusst als Funktion und nicht als Zugriffsregel auf vokabelwelt_sets: Das eigene Konto gleicht nur eigene Portionen ab.
create or replace function public.vokaboom_class_sets()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('set_id', v.set_id, 'data', v.data - 'progress')), '[]'::jsonb)
    from public.vokaboom_classes c join public.vokabelwelt_sets v on v.set_id = any (c.set_ids)
    where public.vokaboom_class_can(c.id) and v.user_id <> (select auth.uid())
      and (v.user_id = c.teacher_id or v.user_id in (select t.teacher_id from public.vokaboom_class_teachers t where t.class_id = c.id));
$$;

revoke execute on function public.vokaboom_invite_create(uuid, text, boolean), public.vokaboom_invite_accept(uuid), public.vokaboom_class_team(uuid),
  public.vokaboom_team_remove(uuid, uuid), public.vokaboom_invite_delete(uuid), public.vokaboom_class_sets(),
  public.vokaboom_team_perms(uuid, uuid, jsonb), public.vokaboom_my_perms() from public, anon;
grant execute on function public.vokaboom_invite_create(uuid, text, boolean), public.vokaboom_invite_accept(uuid), public.vokaboom_class_team(uuid),
  public.vokaboom_team_remove(uuid, uuid), public.vokaboom_invite_delete(uuid), public.vokaboom_class_sets(),
  public.vokaboom_team_perms(uuid, uuid, jsonb), public.vokaboom_my_perms() to authenticated;
revoke execute on function public.vokaboom_invite_info(uuid) from public;
grant execute on function public.vokaboom_invite_info(uuid) to anon, authenticated;

-- Kind: Übungsstand einer Portion speichern
create or replace function public.vokaboom_student_save(p_token uuid, p_set_id text, p_data jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.vokaboom_students;
begin
  select s.* into st from public.vokaboom_sessions x join public.vokaboom_students s on s.id = x.student_id where x.token = p_token;
  if not found then raise exception 'session_invalid' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.vokaboom_classes c where c.id = st.class_id and p_set_id = any (c.set_ids)
      and not coalesce(c.rules -> st.id::text -> 'h', '[]'::jsonb) ? p_set_id) then
    raise exception 'not_assigned' using errcode = 'P0001';
  end if;
  insert into public.vokaboom_progress as pr (student_id, set_id, data, updated_at) values (st.id, p_set_id, p_data, now())
    on conflict (student_id, set_id) do update set data = excluded.data, updated_at = now();
  update public.vokaboom_sessions set last_seen = now() where token = p_token;
end;
$$;

-- Kind: abmelden
create or replace function public.vokaboom_student_logout(p_token uuid)
returns void
language sql security definer set search_path = '' as $$
  delete from public.vokaboom_sessions where token = p_token;
$$;

revoke execute on function public.vokaboom_add_students(uuid, jsonb) from public, anon;
grant execute on function public.vokaboom_add_students(uuid, jsonb) to authenticated;
revoke execute on function public.vokaboom_student_login(text, text), public.vokaboom_student_data(uuid),
  public.vokaboom_student_save(uuid, text, jsonb), public.vokaboom_student_logout(uuid) from public;
grant execute on function public.vokaboom_student_login(text, text), public.vokaboom_student_data(uuid),
  public.vokaboom_student_save(uuid, text, jsonb), public.vokaboom_student_logout(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Audio-Speicher für die Vokaboom-Stimmen
-- Jedes Wort wird einmal auf dem Gerät der Lehrperson erzeugt und hier gespeichert.
-- Lesen darf jede Person (Kinder ohne Konto spielen die Dateien ab), hochladen nur
-- angemeldete Lehrpersonen und nur in ihren eigenen Ordner (Ordnername = Konto-ID).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vokaboom-audio', 'vokaboom-audio', true, 2097152, array['audio/wav'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "vokaboom audio hochladen" on storage.objects;
create policy "vokaboom audio hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'vokaboom-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "vokaboom audio löschen" on storage.objects;
create policy "vokaboom audio löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'vokaboom-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- Cloud-Stimme (Google Text-to-Speech, Edge Function „vokaboom-tts“)
-- Gemeinsamer Speicher: jedes Wort pro Stimme nur einmal für alle. Lesen darf jede Person (Kinder spielen ab),
-- schreiben nur die Edge Function (mit dem Service-Schlüssel) – darum keine Upload-Regeln für Lehrpersonen.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vokaboom-tts', 'vokaboom-tts', true, 1048576, array['audio/mpeg'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Zähler pro Tag und Lehrperson (Tagesgrenze der Edge Function); nur die Funktion liest und schreibt ihn
create table if not exists public.vokaboom_tts_usage (
  day date not null,
  teacher_id uuid not null references auth.users (id) on delete cascade,
  n integer not null default 0,
  primary key (day, teacher_id)
);
alter table public.vokaboom_tts_usage enable row level security; -- keine Policies: nur der Service-Schlüssel
