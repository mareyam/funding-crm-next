-- READ ONLY. Changes nothing. Run in the Supabase SQL editor (project qrlddrrctamkxskzfyyo) and copy the whole result table.
with sheet(section, business) as (values
 ('KILLED IN FINALS','BES''T TRUCKING'),('KILLED IN FINALS','T AND M AUTO REPAIR'),('KILLED IN FINALS','J&E Q TRANSPORTATION'),
 ('KILLED IN FINALS','BARBARA REED PAINTING'),('KILLED IN FINALS','PROGRAMMING SUITE SOLUTIONS'),('KILLED IN FINALS','AKACHI COMMUNITY CARE HOMES'),
 ('OFFER NOT ACCEPTED','BLISSFUL WELLNESS'),('OFFER NOT ACCEPTED','MAMMAS CAFE'),('OFFER NOT ACCEPTED','BDI SERVICES OF TAMPABAY'),
 ('OFFER NOT ACCEPTED','LOVE STORY WEDDINGS'),('OFFER NOT ACCEPTED','HUGHES WEDDING'),('OFFER NOT ACCEPTED','VERCELES CONSTRUCTION'),
 ('OFFER NOT ACCEPTED','VEGAN TIERRA'),('OFFER NOT ACCEPTED','NATHAN COMSTOCK INSURANCE'),('OFFER NOT ACCEPTED','LAFAYETTE SERVICES'),
 ('NOT APPROVED','A&S APPLIANCE'),('NOT APPROVED','JAMES & JORDAN TRUCKING'))
select 'A_SHEET_VS_CRM' as part, s.section as sheet_section, s.business as sheet_name, d.code, d.business as crm_name, d.stage, d.product,
       m.name as owner, d.agent_name, (select count(*) from public.submissions x where x.deal_id = d.id) as lenders,
       (select count(*) from public.offers o where o.deal_id = d.id) as offers
from sheet s left join public.deals d on upper(d.business) like '%' || s.business || '%'
left join public.members m on m.id = d.owner_id
union all
-- every deal Patrick sees with: owner = Patrick, stage = Offers Received, product = MCA
select 'B_PATRICK_OFR_MCA', null, null, d.code, d.business, d.stage, d.product, m.name, d.agent_name,
       (select count(*) from public.submissions x where x.deal_id = d.id), (select count(*) from public.offers o where o.deal_id = d.id)
from public.deals d join public.members m on m.id = d.owner_id
where m.name ilike 'patrick%' and d.stage = 'OFR' and d.product = 'MCA'
union all
-- every deal of Patrick's in Submitted / Lender Review
select 'C_PATRICK_SUB_REV', null, null, d.code, d.business, d.stage, d.product, m.name, d.agent_name,
       (select count(*) from public.submissions x where x.deal_id = d.id), (select count(*) from public.offers o where o.deal_id = d.id)
from public.deals d join public.members m on m.id = d.owner_id
where m.name ilike 'patrick%' and d.stage in ('SUB','REV')
order by 1, 2, 5;
