# Modelo entidad-relación

Toda tabla operativa lleva `business_id`. Las claves foráneas entre tablas de negocio son
compuestas `(id, business_id)`, por lo que la base rechaza referencias entre negocios distintos.
El stock vive solo en `inventory_balances`; `products` no tiene columna de stock.

```mermaid
erDiagram
  businesses ||--|| subscriptions : tiene
  businesses ||--o{ subscription_payments : registra
  businesses ||--o{ users : emplea
  businesses ||--o{ devices : autoriza
  users ||--o{ user_sessions : abre
  devices ||--o{ user_sessions : origen
  businesses ||--o{ categories : define
  categories ||--o{ products : agrupa
  products ||--|| inventory_balances : saldo
  products ||--o{ inventory_movements : historial
  users ||--o{ cash_sessions : abre
  cash_sessions ||--o{ cash_movements : contiene
  cash_sessions ||--o{ sales : agrupa
  users ||--o{ sales : vende
  devices ||--o{ sales : origen
  sales ||--|{ sale_details : detalle
  products ||--o{ sale_details : vendido
  users ||--o{ purchases : registra
  purchases ||--|{ purchase_details : detalle
  products ||--o{ purchase_details : repuesto
  businesses ||--o{ sync_operations : recibe
  businesses ||--o{ sync_conflicts : detecta
  businesses ||--o{ audit_logs : audita
  sales {
    uuid id PK
    uuid business_id FK
    uuid operation_id UK "idempotencia"
    varchar ticket_no UK "prefijo de dispositivo + secuencia"
    timestamptz sold_at "reloj del dispositivo"
    timestamptz received_at "reloj del servidor"
  }
```
