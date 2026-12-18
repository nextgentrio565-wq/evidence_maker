create table anchors (
  case_id              text        not null,
  chunk_index          integer     not null,
  chunk_hash           char(64)    not null,
  chained_hash         char(64)    not null,
  client_timestamp     text        not null,
  server_timestamp_ist text        not null,
  primary key (case_id, chunk_index)
);
