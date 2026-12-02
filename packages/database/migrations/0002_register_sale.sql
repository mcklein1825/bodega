-- Registro atómico e idempotente de una venta (una sola llamada = una transacción).
-- SEGURIDAD: business_id y user_id deben venir del token validado por el backend,
-- NUNCA del cuerpo de la petición del cliente.
create function register_sale(p jsonb) returns jsonb language plpgsql as $$
declare
  v_biz uuid := (p->>'business_id')::uuid;
  v_op uuid := (p->>'operation_id')::uuid;
  v_user uuid := (p->>'user_id')::uuid;
  v_sale uuid := gen_random_uuid();
  v_sync uuid; v_res jsonb; it jsonb; pr products%rowtype;
  v_qty numeric; v_price numeric; v_line numeric; v_bal numeric;
  v_sub numeric := 0; v_disc numeric := coalesce((p->>'discount')::numeric, 0);
  v_recv numeric := (p->>'received')::numeric; v_neg boolean := false;
begin
  insert into sync_operations (business_id, device_id, operation_id, type)
  values (v_biz, (p->>'device_id')::uuid, v_op, 'sale')
  on conflict (business_id, operation_id) do nothing returning id into v_sync;
  if v_sync is null then  -- reenvío: devolver el resultado original
    select result into v_res from sync_operations where business_id = v_biz and operation_id = v_op;
    return v_res;
  end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'EMPTY_SALE'; end if;

  insert into sales (id, business_id, operation_id, user_id, device_id, cash_session_id, ticket_no,
                     payment_method, subtotal, discount, total, sold_at)
  values (v_sale, v_biz, v_op, v_user, (p->>'device_id')::uuid, (p->>'cash_session_id')::uuid,
          p->>'ticket_no', p->>'payment_method', 0, 0, 0, coalesce((p->>'sold_at')::timestamptz, now()));

  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty := (it->>'quantity')::numeric;
    select * into pr from products where id = (it->>'product_id')::uuid and business_id = v_biz and active;
    if not found then raise exception 'PRODUCT_NOT_FOUND:%', it->>'product_id'; end if;
    -- Venta offline: se respeta el precio realmente cobrado; si difiere del catálogo, se marca.
    v_price := coalesce((it->>'unit_price')::numeric, pr.sale_price);
    if v_price <> pr.sale_price then
      insert into sync_conflicts (business_id, operation_id, kind, detail) values
        (v_biz, v_op, 'price_mismatch', jsonb_build_object('product_id', pr.id, 'charged', v_price, 'catalog', pr.sale_price));
    end if;
    v_line := round(v_qty * v_price, 2); v_sub := v_sub + v_line;

    insert into inventory_balances (business_id, product_id, quantity) values (v_biz, pr.id, -v_qty)
    on conflict (business_id, product_id) do update
      set quantity = inventory_balances.quantity - v_qty, updated_at = now()
    returning quantity into v_bal;  -- el UPDATE bloquea la fila: sin carreras entre dispositivos
    if v_bal < 0 then v_neg := true; end if;

    insert into inventory_movements (business_id, product_id, user_id, type, quantity, balance_after,
                                     unit_cost, reference_table, reference_id, occurred_at)
    values (v_biz, pr.id, v_user, 'sale', -v_qty, v_bal, pr.avg_cost, 'sales', v_sale,
            coalesce((p->>'sold_at')::timestamptz, now()));
    insert into sale_details (business_id, sale_id, product_id, product_name, quantity, unit_price, unit_cost, line_total)
    values (v_biz, v_sale, pr.id, pr.name, v_qty, v_price, pr.avg_cost, v_line);
  end loop;

  if v_neg then  -- se conserva la venta; se alerta al administrador
    insert into sync_conflicts (business_id, operation_id, kind, detail)
    values (v_biz, v_op, 'negative_stock', jsonb_build_object('sale_id', v_sale));
  end if;
  update sales set subtotal = v_sub, discount = v_disc, total = v_sub - v_disc, received_amount = v_recv,
         change_amount = case when v_recv is null then null else greatest(v_recv - (v_sub - v_disc), 0) end
   where id = v_sale;
  v_res := jsonb_build_object('sale_id', v_sale, 'ticket_no', p->>'ticket_no',
                              'total', v_sub - v_disc, 'negative_stock', v_neg);
  update sync_operations set result = v_res, status = case when v_neg then 'conflict' else 'processed' end where id = v_sync;
  return v_res;
end $$;
