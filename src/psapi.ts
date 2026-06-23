import axios, {AxiosInstance} from 'axios';
import {log} from './index';
export interface Response {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any[];
  metadata: Metadata | null;
}
export interface Metadata {
  page?: number;
  pagesTotal?: number;
  objectsTotal?: number;
}

export interface TransactionOptions {
  startDate?: string;
  endDate?: string;
  updatedSince?: string;
  uncategorised?: boolean;
  type?: TransactionType;
  needsReview?: boolean;
  search?: string;
  page?: number;
  all?: boolean;
}

type TransactionType = 'debit' | 'credit';

export type CategoryApply = 'uncategorised' | 'all' | 'none';
export class PocketsmithAPI {
  api: AxiosInstance;
  authorisedUser: undefined | {id: string};

  constructor(apiKey: string) {
    this.api = axios.create({
      baseURL: `https://api.pocketsmith.com/v2`,
      headers: {'X-Developer-Key': apiKey},
    });
  }

  async getAuthorisedUser() {
    this.authorisedUser = (await this.api.get('/me')).data;
    return this.authorisedUser;
  }

  async listTransactions(options: TransactionOptions): Promise<Response> {
    if (!this.authorisedUser?.id) {
      await this.getAuthorisedUser();
    }

    const params: Record<string, string | number | undefined> = {
      start_date: options.startDate,
      end_date: options.endDate,
      updated_since: options.updatedSince,
      type: options.type,
      search: options.search,
      page: options.page,
    };

    if (params.start_date && !params.end_date) {
      const currentDate = new Date().toISOString().split('T')[0];
      params.end_date = currentDate;
    }

    if (options.uncategorised) {
      params['uncategorised'] = 1;
    }

    if (options.needsReview) {
      params['needs_review'] = 1;
    }

    log.debug(`request params:\n${JSON.stringify(params, null, 4)}`);
    const response = await this.api.get(`/users/${this.authorisedUser?.id}/transactions`, {params});

    const output = {
      data: response.data,
      metadata: {
        page: options.page || 1,
        pagesTotal: Math.ceil(response.headers.total / response.headers['per-page']),
        objectsTotal: response.headers.total,
      },
    };

    if (options.all) {
      const pages = [];

      for (let i = 2; i <= output.metadata.pagesTotal; i++) {
        params.page = i;
        log.debug(`request params:\n${JSON.stringify(params, null, 4)}`);
        pages.push(this.api.get(`/users/${this.authorisedUser?.id}/transactions`, {params}));
      }
      (await Promise.all(pages)).forEach(o => {
        response.data.push(...o.data);
      });

      output.metadata.pagesTotal = 1;
    }

    return output;
  }

  async getCategories(): Promise<Response> {
    if (!this.authorisedUser?.id) {
      await this.getAuthorisedUser();
    }

    return {
      data: (await this.api.get(`/users/${this.authorisedUser?.id}/categories`)).data,
      metadata: null,
    };
  }

  async getCategoryRules() {
    if (!this.authorisedUser?.id) {
      await this.getAuthorisedUser();
    }

    return {
      data: (await this.api.get(`/users/${this.authorisedUser?.id}/category_rules`)).data,
      metadata: null,
    };
  }

  async newCategoryRule(category: string, keyword: string, apply: CategoryApply = 'uncategorised') {
    const data: Record<string, string | boolean> = {payee_matches: keyword};

    if (apply === 'uncategorised') {
      data['apply_to_uncategorised'] = true;
    }

    if (apply === 'all') {
      data['apply_to_all'] = true;
    }

    log.debug(`category: ${category}`);
    log.debug(`data:\n${JSON.stringify(data, null, 4)}`);

    const response = await this.api.post(`/categories/${category}/category_rules`, data).catch(err => {
      throw new Error(err.response.data.error);
    });

    return {
      data: response.data,
      metadata: null,
    };
  }

  async getFeeds() {
    if (!this.authorisedUser?.id) {
      await this.getAuthorisedUser();
    }

    return {
      data: (await this.api.get(`/users/${this.authorisedUser?.id}/data_feeds_connections`)).data,
      metadata: null,
    };
  }

  async syncFeeds(...id: string[]) {
    return {
      data: await Promise.all(
        id.map(o =>
          this.api
            .put(`/data_feeds_connections/${o}`, {status: 'syncing'})
            .then(o => o.data)
            .catch(e => log.warn(`feed id ${o}: ${e.response.data.error.toLowerCase()}`))
        )
      ),
      metadata: null,
    };
  }

  async getTransaction(transactionId: string | number) {
    const response = await this.api.get(`/transactions/${transactionId}`).catch(err => {
      const errBody = err.response?.data?.error;
      const msg = typeof errBody === 'string' ? errBody : errBody != null ? JSON.stringify(errBody) : err.message;
      throw new Error(msg);
    });

    return {
      data: response.data,
      metadata: null,
    };
  }

  async updateTransaction(transactionId: string | number, body: Record<string, unknown>) {
    const response = await this.api.put(`/transactions/${transactionId}`, body).catch(err => {
      const errBody = err.response?.data?.error;
      const msg = typeof errBody === 'string' ? errBody : errBody != null ? JSON.stringify(errBody) : err.message;
      throw new Error(msg);
    });

    return {
      data: response.data,
      metadata: null,
    };
  }
}
