-- Optional Seed Data for Hydraulic Workshop Directory
-- Run ONLY after 0001_initial_schema.sql and 0002_rls_and_functions.sql

insert into public.items (name, category, default_unit, default_rate, aliases) values
  ('Hydraulic Pipe', 'Hydraulic', 'pcs', 1000, array['pipe', 'hydraulic hose pipe', 'hose pipe']),
  ('Hydraulic Fitting', 'Hydraulic', 'pcs', 500, array['fitting', 'fittings', 'connector', 'nipple']),
  ('Hydraulic Hose Assembly', 'Hydraulic', 'pcs', 1400, array['hose', 'hose assembly', 'high pressure hose']),
  ('Pipe Repair', 'Repair', 'job', 500, array['repair', 'pipe repairing', 'leak repair', 'welding']),
  ('Hose Crimping', 'Service', 'job', 250, array['crimping', 'crimp', 'pressing']),
  ('Coupling', 'Hydraulic', 'pcs', 350, array['coupler', 'quick coupling', 'male female']),
  ('O-Ring / Seal Kit', 'Spares', 'set', 180, array['seal', 'o ring', 'seal kit']),
  ('Valve Repair', 'Repair', 'job', 800, array['valve', 'control valve repair']),
  ('Cylinder Seal Replacement', 'Repair', 'job', 1600, array['cylinder', 'ram seal', 'piston seal']),
  ('Banjo Bolt & Washer', 'Spares', 'set', 120, array['banjo', 'washer', 'bolt']),
  ('Swivel Elbow', 'Hydraulic', 'pcs', 420, array['elbow', 'swivel', 'bend']),
  ('Pressure Testing', 'Service', 'job', 300, array['testing', 'pressure check', 'hydro test'])
on conflict do nothing;
