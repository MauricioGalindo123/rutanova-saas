// In-memory D1-compatible adapter for isolated maintenance rehearsals.
export function sqliteD1(db) {
  return {
    prepare(sql) {
      const statement = (values) => ({
        bind(...input) {
          return statement(input);
        },
        async first(column) {
          const row = db.prepare(sql).get(...values);
          return column ? (row?.[column] ?? null) : (row ?? null);
        },
        async all() {
          const results = db.prepare(sql).all(...values);
          return {
            success: true,
            results,
            meta: { changes: db.prepare('SELECT changes() AS n').get().n },
          };
        },
        async raw() {
          const query = db.prepare(sql);
          query.setReturnArrays(true);
          return query.all(...values);
        },
        async run() {
          const result = db.prepare(sql).run(...values);
          return {
            success: true,
            results: [],
            meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) },
          };
        },
      });
      return statement([]);
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = [];
        for (const query of statements) results.push(await query.all());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
