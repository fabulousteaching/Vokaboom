-- Vokaboom: Demo-Daten für eine Testklasse (zum Vorführen)
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- Trägt für jedes Kind einer Klasse einen erfundenen, jeweils anderen Übungsstand ein: Übungszeit der letzten
-- vier Wochen, Prozente pro Portion, Lernweg, schwierige Wörter, Wiederholen-Kasten, Spiel-Rekorde und Münzen.
-- Jedes Kind bekommt einen «Typ»: sehr sicher, hat Mühe, fleissig, länger nicht geübt, spielt lieber,
-- noch nie geübt, solide, neu dabei (ab dem 9. Kind geht es von vorne los, mit anderen Zufallswerten).
--
-- So geht's:
--   1. Unten bei «klasse» den Namen deiner Testklasse eintragen (genau so, wie er in Vokaboom steht).
--   2. Alles im Supabase SQL Editor einfügen und «Run» klicken. Unten erscheint eine Liste: welches Kind welchen Typ hat.
--   3. In Vokaboom die Klasse öffnen → «Übersicht» → «Aktualisieren».
--
-- Gut zu wissen:
--   • Nur für eine Testklasse! Der bisherige Übungsstand der Kinder dieser Klasse wird ersetzt.
--     Haben in der Klasse schon mehr als 3 Kinder selbst geübt, bricht das Skript zur Sicherheit ab (siehe «sicher»).
--   • Die Klasse braucht freigegebene Portionen (Bereich «Portionen»), sonst gibt es nichts einzutragen.
--   • Nochmals ausführen = neue Zufallswerte, passend zum heutigen Datum. Demo-Münzen werden dabei ersetzt, nicht addiert.
--   • Wieder wegräumen: «modus» auf 'loeschen' stellen und nochmals «Run». Dann ist der Demo-Übungsstand weg und
--     die Demo-Münzen werden wieder abgezogen.
--   • Avatare: Mit den Münzen kannst du über die Kinder-Ansicht für einzelne Kinder etwas kaufen und sie einkleiden.

drop table if exists pg_temp.demo_liste;
create temp table demo_liste (nr integer, kind text, typ text, portionen integer, muenzen integer);

do $$
declare
  -- ═══════════════ Hier anpassen ═══════════════
  klasse      text    := 'Testklasse';  -- Name der Klasse, genau wie in Vokaboom
  konto_email text    := '';            -- nur nötig, wenn mehrere Klassen so heissen: E-Mail-Adresse deines Vokaboom-Kontos
  modus       text    := 'fuellen';     -- 'fuellen' = Demo-Daten eintragen · 'loeschen' = Demo-Daten wieder entfernen
  sicher      boolean := false;         -- auf true stellen, falls das Skript meint, es sei eine echte Klasse – es aber deine Testklasse ist
  -- ═════════════════════════════════════════════

  tz       constant text := 'Europe/Zurich';
  heute    date   := (now() at time zone 'Europe/Zurich')::date;
  jetzt_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  mit_muenzen boolean := to_regclass('public.fab_avatars') is not null and to_regclass('public.fab_coin_log') is not null;

  -- Die Typen (Reihenfolge so gewählt, dass schon 3–4 Kinder ganz verschieden aussehen)
  t_name  text[]    := array['sehr sicher', 'hat Mühe', 'fleissig', 'länger nicht geübt', 'spielt lieber', 'noch nie geübt', 'solide', 'neu dabei'];
  t_last  int[]     := array[0,    0,    0,    9,    2,    -1,   1,    4];    -- vor wie vielen Tagen zuletzt geübt (-1 = nie)
  t_days  int[]     := array[14,   9,    10,   4,    6,    0,    7,    1];    -- an wie vielen Tagen in den letzten 4 Wochen
  t_min   int[]     := array[22,   18,   16,   9,    15,   0,    12,   7];    -- Minuten pro Übungstag
  t_acc   numeric[] := array[0.96, 0.62, 0.88, 0.74, 0.70, 0,    0.79, 0.82]; -- Anteil richtiger Antworten
  t_cover numeric[] := array[1.0,  0.9,  1.0,  0.6,  0.5,  0,    0.85, 0.35]; -- Anteil der Wörter, die geübt wurden
  t_steps int[]     := array[5,    3,    5,    2,    1,    0,    4,    1];    -- Lernweg: so viele von Lernkarten, Schreiben, Aussprechen, Hören & Schreiben, Test
  t_game  numeric[] := array[0.15, 0.2,  0.25, 0.3,  0.75, 0,    0.3,  0.4];  -- Anteil der Zeit in Spielen
  t_rev   numeric[] := array[0.2,  0.25, 0.15, 0,    0,    0,    0.1,  0];    -- Anteil der Zeit im Wiederholen
  t_coins int[]     := array[58,   33,   41,   12,   24,   0,    27,   6];    -- Münzen (ungefähr)
  stepk   text[]    := array['cards', 'write', 'speak', 'dictation', 'test'];
  spiele  text[]    := array['rain', 'balloon', 'memory', 'fish', 'runner', 'blitz', 'snake', 'bridge', 'potion', 'detective'];
  srs     int[]     := array[1, 3, 7, 14, 30];                                 -- Wiederholen: Tage bis zur nächsten Runde je Fach

  cl     public.vokaboom_classes;
  st     record;
  anz    integer;
  echt   integer;
  ti     integer;
  sids   text[];
  ns     integer;
  lastd  integer;
  ndays  integer;
  d_off  int[];
  d_set  int[];
  d_min  int[];
  o      integer;
  si     integer;
  sid    text;
  k      integer;
  j      integer;
  q      integer;
  lg     jsonb;
  tag    jsonb;
  sdays  int[];
  nd     integer;
  sek    integer;
  gsek   integer;
  rsek   integer;
  esek   integer;
  a      integer;
  m1     text;
  m2     text;
  mk     text[];
  ms     int[];
  emodes text[];
  gespielt text[];
  rate   numeric;
  acc    numeric;
  na     integer;
  nok    integer;
  wids   text[];
  nw     integer;
  cnt    integer;
  wacc   numeric;
  wn     integer;
  wbad   integer;
  walm   integer;
  wlast  text;
  od     integer;
  tms    bigint;
  box    integer;
  due    bigint;
  byj    jsonb;
  cur    jsonb;
  m      text;
  ent    jsonb;
  woerter jsonb;
  prog   jsonb;
  rek    jsonb;
  nset   integer;
  kk     text;
  alt    integer;
  mz     integer;
begin
  if modus not in ('fuellen', 'loeschen') then
    raise exception 'Bei «modus» bitte ''fuellen'' oder ''loeschen'' eintragen.';
  end if;

  -- Klasse suchen
  select count(*) into anz from public.vokaboom_classes c left join auth.users u on u.id = c.teacher_id
    where lower(btrim(c.name)) = lower(btrim(klasse)) and (btrim(konto_email) = '' or lower(u.email) = lower(btrim(konto_email)));
  if anz = 0 then
    raise exception 'Keine Klasse mit dem Namen «%» gefunden. Bitte den Namen oben genau so eintragen, wie er in Vokaboom steht.', klasse;
  end if;
  if anz > 1 then
    raise exception 'Es gibt % Klassen mit dem Namen «%». Bitte oben zusätzlich bei «konto_email» die E-Mail-Adresse deines Kontos eintragen.', anz, klasse;
  end if;
  select c.* into cl from public.vokaboom_classes c left join auth.users u on u.id = c.teacher_id
    where lower(btrim(c.name)) = lower(btrim(klasse)) and (btrim(konto_email) = '' or lower(u.email) = lower(btrim(konto_email)));

  -- Schutz für echte Klassen: Wie viele Kinder haben schon selbst geübt (nicht Demo)?
  select count(distinct p.student_id) into echt
    from public.vokaboom_progress p join public.vokaboom_students s on s.id = p.student_id
    where s.class_id = cl.id and not p.data ? 'demo';
  if modus = 'fuellen' and echt > 3 and not sicher then
    raise exception 'Vorsicht: In «%» haben schon % Kinder selbst geübt – das sieht nach einer echten Klasse aus. Ist es wirklich deine Testklasse, stell oben «sicher» auf true.', cl.name, echt;
  end if;
  if modus = 'fuellen' and coalesce(cardinality(cl.set_ids), 0) = 0 then
    raise exception 'In «%» ist noch keine Portion freigegeben. Gib zuerst im Bereich «Portionen» eine oder mehrere frei.', cl.name;
  end if;

  for st in
    select x.* from (select s.*, row_number() over (order by s.created_at, s.first_name, s.id)::int as nr
                     from public.vokaboom_students s where s.class_id = cl.id) x
    order by x.nr
  loop
    ti := 1 + (st.nr - 1) % 8;
    kk := 'v:' || st.id;
    mz := 0;
    nset := 0;

    -- ───── wegräumen (immer zuerst: alter Demo-Stand und alte Demo-Münzen) ─────
    if modus = 'loeschen' then
      delete from public.vokaboom_progress p where p.student_id = st.id and p.data ? 'demo';
    else
      delete from public.vokaboom_progress p where p.student_id = st.id; -- Testklasse: alles ersetzen
    end if;
    if mit_muenzen then
      select coalesce(sum(l.delta), 0)::int into alt from public.fab_coin_log l where l.kid_key = kk and l.reason = 'demo-daten';
      if alt <> 0 then
        update public.fab_avatars f set coins = greatest(0, f.coins - alt), earned = greatest(0, f.earned - alt), updated_at = now() where f.kid_key = kk;
        delete from public.fab_coin_log l where l.kid_key = kk and l.reason = 'demo-daten';
      end if;
    end if;

    if modus = 'loeschen' then
      insert into demo_liste values (st.nr, st.first_name || case when st.last_initial <> '' then ' ' || st.last_initial || '.' else '' end, 'Demo-Daten entfernt', 0, 0);
      continue;
    end if;

    -- ───── Portionen dieses Kindes (freigegeben, nicht für das Kind ausgeschaltet) ─────
    select coalesce(array_agg(x.set_id order by x.pos), '{}') into sids
    from (select distinct on (v.set_id) v.set_id, array_position(cl.set_ids, v.set_id) as pos
          from public.vokabelwelt_sets v
          where v.set_id = any (cl.set_ids)
            and (v.user_id = cl.teacher_id or v.user_id in (select t.teacher_id from public.vokaboom_class_teachers t where t.class_id = cl.id))
            and not coalesce(cl.rules -> st.id::text -> 'h', '[]'::jsonb) ? v.set_id
          order by v.set_id, (v.user_id = cl.teacher_id) desc) x;
    ns := coalesce(array_length(sids, 1), 0);

    -- ───── Übungstage: wann, wie lange, welche Portion ─────
    d_off := '{}'; d_set := '{}'; d_min := '{}';
    if t_last[ti] >= 0 and ns > 0 then
      lastd := t_last[ti] + case when st.nr > 8 then floor(random() * 2)::int else 0 end;
      ndays := greatest(1, t_days[ti] + floor(random() * 3)::int - 1);
      select array_agg(z.o order by z.o) into d_off
      from (select lastd as o
            union
            (select g from generate_series(lastd + 1, 27) g order by random() limit ndays - 1)) z;
      foreach o in array d_off loop
        -- neuere Portionen (weiter hinten in der Liste) eher in den letzten Tagen
        d_set := d_set || least(ns, greatest(1, ceil(ns * (1 - o / 28.0))::int + floor(random() * 3)::int - 1));
        d_min := d_min || greatest(3, round(t_min[ti] * (0.6 + random() * 0.8))::int);
      end loop;
    end if;

    for si in 1 .. ns loop
      sid := sids[si];
      lg := '{}'; sdays := '{}'; emodes := '{}'; gespielt := '{}';

      -- Übungszeit pro Tag (wie js/practicelog.js: { "2026-12-01": { "write": [Sekunden, Antworten, richtig], "g:rain": [...] } })
      for k in 1 .. coalesce(array_length(d_off, 1), 0) loop
        continue when d_set[k] <> si;
        sdays := sdays || d_off[k];
        sek  := d_min[k] * 60;
        gsek := (round(sek * least(0.95, t_game[ti] * (0.5 + random())) / 10) * 10)::int;
        rsek := case when t_rev[ti] > 0 and random() < 0.7 then (round(sek * t_rev[ti] * (0.5 + random()) / 10) * 10)::int else 0 end;
        esek := greatest(0, sek - gsek - rsek);
        mk := '{}'; ms := '{}';
        if esek >= 60 and t_steps[ti] > 0 then
          m1 := stepk[1 + floor(random() * t_steps[ti])::int];
          m2 := stepk[1 + floor(random() * t_steps[ti])::int];
          if m1 = m2 or esek < 240 then
            mk := mk || m1; ms := ms || esek;
          else
            a := (round(esek * (0.45 + random() * 0.25) / 10) * 10)::int;
            mk := mk || m1 || m2; ms := ms || a || (esek - a);
          end if;
        else
          gsek := gsek + esek;
        end if;
        if gsek >= 30 then
          m := spiele[1 + floor(random() * array_length(spiele, 1))::int];
          mk := mk || ('g:' || m); ms := ms || gsek;
          if not m = any (gespielt) then gespielt := gespielt || m; end if;
        end if;
        if rsek >= 30 then mk := mk || 'review'::text; ms := ms || rsek; end if;
        tag := '{}';
        for j in 1 .. coalesce(array_length(mk, 1), 0) loop
          rate := case when mk[j] like 'g:%' then 7 when mk[j] = 'review' then 4 else 5 end;
          acc  := least(1, greatest(0.2, t_acc[ti] + case when mk[j] like 'g:%' then 0.05 else 0 end + (random() - 0.5) * 0.12));
          na   := greatest(1, round(ms[j] / 60.0 * rate * (0.7 + random() * 0.6))::int);
          nok  := least(na, round(na * acc)::int);
          tag  := tag || jsonb_build_object(mk[j], jsonb_build_array(ms[j], na, nok));
          if mk[j] not like 'g:%' and not mk[j] = any (emodes) then emodes := emodes || mk[j]; end if;
        end loop;
        lg := lg || jsonb_build_object(to_char(heute - d_off[k], 'YYYY-MM-DD'), tag);
      end loop;
      nd := coalesce(array_length(sdays, 1), 0);
      continue when nd = 0;

      prog := jsonb_build_object('demo', true, 'log', lg);

      -- Wörter (wie js/modes.js trackWord und js/review.js srsUpdate)
      select coalesce(array_agg(w ->> 'id' order by random()), '{}') into wids
      from public.vokabelwelt_sets v,
           jsonb_array_elements(case when jsonb_typeof(v.data -> 'words') = 'array' then v.data -> 'words' else '[]'::jsonb end) w
      where v.set_id = sid and w ->> 'id' is not null
        and (v.user_id = cl.teacher_id or v.user_id in (select t.teacher_id from public.vokaboom_class_teachers t where t.class_id = cl.id));
      nw := coalesce(array_length(wids, 1), 0);

      if cardinality(emodes) > 0 and nw > 0 then
        woerter := '{}';
        cnt := least(nw, greatest(1, ceil(nw * t_cover[ti] * (0.85 + random() * 0.15))::int));
        for j in 1 .. cnt loop
          wacc := least(0.99, greatest(0.15, t_acc[ti] + (random() - 0.5) * 0.45));
          wn := least(14, 1 + floor(random() * (1 + nd * 1.6))::int);
          wbad := 0;
          for q in 1 .. wn loop
            if random() > wacc then wbad := wbad + 1; end if;
          end loop;
          walm := case when wbad < wn and random() < 0.12 then 1 else 0 end;
          wlast := case when wbad > 0 and random() < (1 - wacc) * 1.3 then 'wrong' when walm > 0 and random() < 0.3 then 'almost' else 'correct' end;
          -- zuletzt geübt: meist am letzten Übungstag dieser Portion (sichere Kinder fast immer – bei ihnen ist kaum etwas fällig)
          od := case when random() < greatest(0.65, t_acc[ti]) then sdays[1] else sdays[1 + floor(random() * nd)::int] end;
          tms := floor(extract(epoch from (((heute - od) + time '13:30' + random() * interval '6 hours') at time zone tz)) * 1000)::bigint;
          if tms > jetzt_ms then tms := jetzt_ms - floor(random() * 3600000)::bigint; end if;
          if wlast = 'wrong' then box := 1;
          else box := least(5, greatest(1, round((wn - wbad) * 0.55 + wacc * 2 - 0.6 + random() + case when t_acc[ti] >= 0.85 then 1 else 0 end)::int));
          end if;
          due := floor(extract(epoch from (((heute - od) + srs[box])::timestamp at time zone tz)) * 1000)::bigint;
          byj := '{}';
          for q in 1 .. wn loop
            m := emodes[1 + floor(random() * cardinality(emodes))::int];
            cur := coalesce(byj -> m, '[0, 0]'::jsonb);
            byj := byj || jsonb_build_object(m, jsonb_build_array((cur ->> 0)::int + 1, (cur ->> 1)::int + case when q <= wbad then 1 else 0 end));
          end loop;
          ent := jsonb_build_object('n', wn, 'bad', wbad, 'almost', walm, 'last', wlast, 't', tms, 'by', byj, 'box', box, 'due', due);
          if 'review' = any (emodes) and random() < 0.6 then ent := ent || jsonb_build_object('rt', tms); end if;
          woerter := woerter || jsonb_build_object(wids[j], ent);
        end loop;
        prog := prog || jsonb_build_object('words', woerter);

        -- Lernweg (Lernkarten, Schreiben, Aussprechen, Hören & Schreiben, Test)
        for q in 1 .. t_steps[ti] loop
          od := sdays[1 + floor(random() * nd)::int];
          tms := least(jetzt_ms, floor(extract(epoch from (((heute - od) + time '13:30' + random() * interval '6 hours') at time zone tz)) * 1000)::bigint);
          acc := least(1, greatest(0.2, t_acc[ti] + (random() - 0.5) * 0.15));
          prog := prog || jsonb_build_object(stepk[q], case stepk[q]
            when 'cards' then jsonb_build_object('known', round(nw * acc)::int, 'total', nw, 'date', tms)
            when 'write' then jsonb_build_object('correct', round(nw * acc)::int, 'total', nw, 'dir', 'de', 'date', tms)
            when 'test'  then jsonb_build_object('best', least(100, round(acc * 100)::int + floor(random() * 7)::int), 'last', round(acc * 100)::int, 'date', tms)
            else jsonb_build_object('correct', round(nw * acc)::int, 'total', nw, 'date', tms) end);
        end loop;
      end if;

      -- Spiel-Rekorde (nur für Spiele mit Rekord-Anzeige)
      rek := '{}';
      foreach m in array gespielt loop
        if m in ('balloon', 'blitz', 'runner') then
          rek := rek || jsonb_build_object(m, jsonb_build_object('best', 6 + floor(random() * 22)::int, 'last', 3 + floor(random() * 10)::int, 'date', jetzt_ms - floor(random() * 5 * 864e5)::bigint));
        end if;
      end loop;
      if rek <> '{}' then prog := prog || jsonb_build_object('games', rek); end if;

      insert into public.vokaboom_progress (student_id, set_id, data, updated_at) values (st.id, sid, prog, now())
        on conflict (student_id, set_id) do update set data = excluded.data, updated_at = excluded.updated_at;
      nset := nset + 1;
    end loop;

    -- ───── Münzen ─────
    if mit_muenzen and t_coins[ti] > 0 then
      mz := greatest(1, round(t_coins[ti] * (0.8 + random() * 0.4))::int);
      insert into public.fab_avatars (kid_key) values (kk) on conflict do nothing;
      update public.fab_avatars f set coins = f.coins + mz, earned = f.earned + mz, updated_at = now() where f.kid_key = kk;
      insert into public.fab_coin_log (kid_key, delta, reason) values (kk, mz, 'demo-daten');
    end if;

    insert into demo_liste values (st.nr, st.first_name || case when st.last_initial <> '' then ' ' || st.last_initial || '.' else '' end,
      t_name[ti] || case when ns = 0 then ' (keine Portion für dieses Kind)' else '' end, nset, mz);
  end loop;

  if not exists (select 1 from demo_liste) then
    raise exception 'In «%» sind noch keine Kinder. Lege zuerst im Bereich «Kinder» ein paar Test-Kinder an.', cl.name;
  end if;
end $$;

select nr as "Nr.", kind as "Kind", typ as "Typ", portionen as "Portionen mit Daten", muenzen as "Münzen (Demo)"
from demo_liste order by nr;
