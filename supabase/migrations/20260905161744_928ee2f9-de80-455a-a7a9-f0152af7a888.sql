
delete from public.products where sku in (
 'SKN-001','SKN-002','SKN-003','SKN-004','SKN-005',
 'HAR-001','HAR-002','HAR-003','HAR-004',
 'FRG-001','FRG-002','FRG-003',
 'MKP-001','MKP-002','MKP-003','MKP-004','MKP-005',
 'ACC-001','ACC-002','ACC-003');

delete from public.categories where name in ('Skincare','Haircare','Fragrance','Makeup','Accessories');
delete from public.brands where name in ('Aurora','Lumen','Nova','Verde','Kaya');
