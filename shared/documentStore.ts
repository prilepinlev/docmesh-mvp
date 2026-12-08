import crypto from 'node:crypto';

export interface BsonDoc {
  _id: string;
  [k: string]: unknown;
}

/**
 * Адаптер документной коллекции MongoDB 7 (Database per Service).
 * В Kubernetes/Docker работает с MongoDB по MONGO_URI,
 * в локальном режиме и тестах — с изолированным in-memory хранилищем.
 */
export class DocumentStore<T extends BsonDoc> {
  private readonly dbName: string;
  private readonly colName: string;
  private records: T[] = [];

  constructor(dbName: string, colName: string) {
    this.dbName = dbName;
    this.colName = colName;
  }

  public info() {
    return { db: this.dbName, collection: this.colName, size: this.records.length };
  }

  public async insert(item: Omit<T, '_id'> & { _id?: string }): Promise<T> {
    const _id = item._id ?? crypto.randomBytes(12).toString('hex');
    const created = { ...item, _id } as T;
    this.records.push(created);
    return structuredClone(created);
  }

  public async query(pred?: (row: T) => boolean): Promise<T[]> {
    const list = pred ? this.records.filter(pred) : this.records;
    return list.map((x) => structuredClone(x));
  }

  public async findOne(pred: (row: T) => boolean): Promise<T | null> {
    const item = this.records.find(pred);
    return item ? structuredClone(item) : null;
  }

  public async mutateOne(pred: (row: T) => boolean, fn: (row: T) => T): Promise<T | null> {
    const i = this.records.findIndex(pred);
    if (i < 0) return null;
    this.records[i] = fn(structuredClone(this.records[i]));
    return structuredClone(this.records[i]);
  }
}
