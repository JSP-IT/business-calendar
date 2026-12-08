-- The last import of a JSP-IT Business Suite export (POST /api/suite/import): the export's id, which GET
-- /api/suite/import gives back as importedFrom. One row at most.
CREATE TABLE suite_import (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  export_id   TEXT    NOT NULL,
  imported_at TEXT    NOT NULL,
  imported_by INTEGER REFERENCES users (id) ON DELETE SET NULL
);
