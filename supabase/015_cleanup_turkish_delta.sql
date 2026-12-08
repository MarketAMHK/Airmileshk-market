-- AirMilesHK Marketplace — data clean-up (run AFTER 014)
--  • Merge translated Turkish programme names into "Turkish Miles&Smiles"
--    (they came from browsers auto-translating the programme dropdown).
--  • Fix the Delta ad that showed "by None", US$51,935 and "SLIVER".

update public.listings set programme = 'Turkish Miles&Smiles', programme_type = 'airline'
 where programme in ('Millas y sonrisas turcas', 'Турецкие мили и улыбки', 'Turkish airlines miles&smiles')
    or (programme ilike '%turk%' and programme <> 'Turkish Miles&Smiles');

do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='quote_requests' and column_name='programme') then
    execute $q$update public.quote_requests set programme = 'Turkish Miles&Smiles'
      where programme in ('Millas y sonrisas turcas', 'Турецкие мили и улыбки', 'Turkish airlines miles&smiles')
         or (programme ilike '%turk%' and programme <> 'Turkish Miles&Smiles')$q$;
  end if;
end $$;

-- Delta ad: the balance was typed into the price. Make it "open to offers".
update public.listings
   set whole_price_usd = null, price_mode = 'offers', elite_status = 'Silver'
 where id = 'e711e9bd-d849-4e63-9d47-b8f84a7c8a5f';

-- Seller typed "None" as their public name: use their first name instead.
update public.profiles
   set display_name = initcap(split_part(trim(full_name), ' ', 1))
 where lower(trim(display_name)) in ('none', 'null', 'n/a', 'na', '-')
   and coalesce(trim(full_name), '') <> '';

select
  (select string_agg(programme || '=' || n, ' ; ') from (select programme, count(*) n from public.listings where programme ilike '%turk%' or programme ilike '%турец%' or programme ilike '%millas%' group by 1) x) as turkish,
  (select whole_price_usd::text || ' / ' || price_mode || ' / ' || elite_status from public.listings where id = 'e711e9bd-d849-4e63-9d47-b8f84a7c8a5f') as delta_ad,
  (select count(*) from public.profiles where lower(trim(display_name)) in ('none','null','n/a','na','-')) as bad_names_left;
