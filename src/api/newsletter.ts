import axios from 'axios';
import { ApiError, toApiError } from './errors';
import { apiClient } from './client';
import { getAuthRequestConfig } from '../auth/session';
import {
  reportScanError,
  startScanMeasurement,
  type FinishScanMeasurement,
} from '../observability/scan';
import { getSessionVersion, isCurrentSession } from '../utils/authSession';
import { getScanFilesSize } from '../utils/scanFileSize';

export type NewsletterStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'PAUSED';

export type PausedStage = 'OCR' | 'TRANSLATION';
export type PausedReason = 'OCR_FAILED' | 'UNREADABLE' | 'TRANSLATION_FAILED';

export interface NewsletterStatusResult {
  status: NewsletterStatus;
  progressPercent: number;
  progressMessage: string;
  errorMessage?: string;
  failureStage?: string;
  canRetry?: boolean;
  sourceType?: SourceType;
  totalPages?: number;
  processedPages?: number;
  pausedPageNo?: number;
  pausedStage?: PausedStage;
  pausedReason?: PausedReason;
  retryCount?: number;
  retryable?: boolean;
  skippable?: boolean;
}

export class NewsletterApiError extends ApiError {}

const wrapError = (error: unknown) => toApiError(error, NewsletterApiError);

const getAuthConfig = (version?: number) =>
  getAuthRequestConfig(
    () => new NewsletterApiError('UNAUTHORIZED', '로그인이 필요합니다.'),
    version
  );

interface RNFile {
  uri: string;
  name: string;
  type: string;
}

const getMimeType = (uri: string) => {
  const ext = uri.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'png') return 'image/png';
  return 'image/jpeg';
};

interface NewsletterStartResult extends NewsletterResumeResult {
  responseReceivedAt: number;
}

export const uploadNewsletter = async (
  photoUris: string[],
  childId?: number,
  signal?: AbortSignal
): Promise<NewsletterStartResult> => {
  const session = getSessionVersion();
  let finish: FinishScanMeasurement | undefined;
  try {
    const config = await getAuthConfig();
    const formData = new FormData();
    photoUris.forEach((photoUri) => {
      const filename = photoUri.split('/').pop() ?? 'scan.jpg';
      const mimeType = getMimeType(photoUri);
      const filePayload: RNFile = { uri: photoUri, name: filename, type: mimeType };
      formData.append('files', filePayload as unknown as Blob);
    });

    const params: Record<string, unknown> = { language: 'KO' };
    if (childId !== undefined && !Number.isNaN(childId)) {
      params.childId = childId;
    }

    finish = startScanMeasurement('upload', {
      pageCount: photoUris.length,
      inputBytes: getScanFilesSize(photoUris),
    });
    const response = await apiClient.post<{ result: NewsletterResumeResult }>(
      '/api/v1/newsletters',
      formData,
      {
        ...config,
        headers: {
          ...config.headers,
          'Content-Type': 'multipart/form-data',
        },
        params,
        timeout: 60000,
        signal,
      }
    );

    const responseReceivedAt = performance.now();
    finish('success');
    return { ...response.data.result, responseReceivedAt };
  } catch (error) {
    const cause = wrapError(error);
    const current = finish
      ? finish(axios.isCancel(cause) ? 'cancelled' : 'failed')
      : isCurrentSession(session);
    if (current) {
      reportScanError('upload', cause);
    }
    throw cause;
  }
};

export interface DateCandidate {
  originalText: string;
  normalizedDate: string;
  startOffset: number;
  endOffset: number;
  extractionType: string;
}

export type SourceType = 'PDF' | 'IMAGE';
export type PageStatus =
  | 'PENDING'
  | 'OCR_DONE'
  | 'SUCCESS'
  | 'OCR_FAILED'
  | 'UNREADABLE'
  | 'TRANSLATION_FAILED'
  | 'SKIPPED'
  | string;

export interface OverlayBlock {
  blockNo: number;
  originalText: string;
  translatedText?: string;
  box: { x: number; y: number; width: number; height: number };
}

export interface TranslationPage {
  pageNo: number;
  status: PageStatus;
  originalText?: string;
  translatedText?: string;
  imageUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  blocks?: OverlayBlock[];
}

export interface NewsletterTranslationResult {
  originalText: string;
  translatedText?: string;
  language: string;
  fileUrl: string;
  dateCandidates?: DateCandidate[];
  sourceType?: SourceType;
  totalPages?: number;
  pages?: TranslationPage[];
}

export const getNewsletterTranslation = async (
  newsletterId: number,
  signal?: AbortSignal
): Promise<NewsletterTranslationResult> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.get<{ result: NewsletterTranslationResult }>(
      `/api/v1/newsletters/${newsletterId}/translation`,
      { ...config, signal }
    );
    return response.data.result;
  } catch (error) {
    throw wrapError(error);
  }
};

export type ChecklistItemType = 'CHECKLIST' | 'TODO';

export interface ChecklistItem {
  checklistId: number;
  type: ChecklistItemType;
  content: string;
  detail: string | null;
  isCompleted: boolean;
  targetDate: string | null;
  targetDateLabel: string | null;
}

export const getNewsletterChecklist = async (
  newsletterId: number,
  type?: ChecklistItemType,
  signal?: AbortSignal
): Promise<ChecklistItem[]> => {
  try {
    const config = await getAuthConfig();
    const params: Record<string, string> = {};
    if (type) params.type = type;
    const response = await apiClient.get<{ result: { items: ChecklistItem[] } }>(
      `/api/v1/newsletters/${newsletterId}/checklist`,
      { ...config, params, signal }
    );
    return response.data.result.items;
  } catch (error) {
    throw wrapError(error);
  }
};

export interface NewsletterDetail {
  newsletterId: number;
  title: string;
  childName: string | null;
  summary: string;
  originalText: string;
  translatedText: string | null;
  language: string;
  isCalendarRegistered: boolean;
  createdAt: string;
}

export const getNewsletterDetail = async (
  newsletterId: number,
  signal?: AbortSignal
): Promise<NewsletterDetail> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.get<{ result: NewsletterDetail }>(
      `/api/v1/newsletters/${newsletterId}`,
      { ...config, signal }
    );
    return response.data.result;
  } catch (error) {
    throw wrapError(error);
  }
};

export interface NewsletterSummaryResult {
  title: string;
  summary: string;
}

export const getNewsletterSummary = async (
  newsletterId: number,
  signal?: AbortSignal
): Promise<NewsletterSummaryResult> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.get<{ result: NewsletterSummaryResult }>(
      `/api/v1/newsletters/${newsletterId}/summary`,
      { ...config, signal }
    );
    return response.data.result;
  } catch (error) {
    throw wrapError(error);
  }
};

export const getNewsletterStatus = async (
  newsletterId: number,
  signal?: AbortSignal
): Promise<NewsletterStatusResult> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.get<{ result: NewsletterStatusResult }>(
      `/api/v1/newsletters/${newsletterId}/status`,
      { ...config, signal }
    );
    return response.data.result;
  } catch (error) {
    throw wrapError(error);
  }
};

export interface NewsletterResumeResult {
  newsletterId: number;
  status: NewsletterStatus;
}

export const resumeNewsletter = async (
  newsletterId: number,
  signal?: AbortSignal
): Promise<NewsletterStartResult> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.post<{ result: NewsletterResumeResult }>(
      `/api/v1/newsletters/${newsletterId}/resume`,
      undefined,
      { ...config, signal }
    );
    return { ...response.data.result, responseReceivedAt: performance.now() };
  } catch (error) {
    throw wrapError(error);
  }
};

export const retryAnalysis = async (
  newsletterId: number,
  signal?: AbortSignal
): Promise<NewsletterResumeResult> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.post<{ result: NewsletterResumeResult }>(
      `/api/v1/newsletters/${newsletterId}/analysis/retry`,
      undefined,
      { ...config, signal }
    );
    return response.data.result;
  } catch (error) {
    throw wrapError(error);
  }
};

export const skipNewsletterPage = async (
  newsletterId: number,
  pageNo: number,
  signal?: AbortSignal
): Promise<NewsletterResumeResult> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.post<{ result: NewsletterResumeResult }>(
      `/api/v1/newsletters/${newsletterId}/pages/${pageNo}/skip`,
      undefined,
      { ...config, signal }
    );
    return response.data.result;
  } catch (error) {
    throw wrapError(error);
  }
};

export interface RecentNewsletterItem {
  newsletterId: number;
  title: string | null;
  childName: string | null;
  childGrade: number | null;
}

export interface RecentNewsletterGroup {
  date: string;
  items: RecentNewsletterItem[];
}

export const getRecentNewsletters = async (
  limit?: number,
  signal?: AbortSignal
): Promise<RecentNewsletterGroup[]> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.get<{ result: { groups: RecentNewsletterGroup[] } }>(
      '/api/v1/newsletters/recent',
      { ...config, params: { limit: limit ?? 5 }, signal }
    );
    return response.data.result.groups ?? [];
  } catch (error) {
    throw wrapError(error);
  }
};

export interface NewsletterItem {
  newsletterId: number;
  title: string | null;
  childName: string | null;
  childGrade: number | null;
  childColor: string | null;
  isCalendarRegistered: boolean;
  createdAt: string;
  status?: NewsletterStatus;
}

export interface NewsletterListResult {
  newsletters: NewsletterItem[];
  totalCount: number;
}

export interface ConversationTopic {
  topicId: number;
  topic: string;
}

export const getConversationTopics = async (
  newsletterId: number,
  signal?: AbortSignal
): Promise<ConversationTopic[]> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.get<{ result: { topics: ConversationTopic[] } }>(
      `/api/v1/newsletters/${newsletterId}/conversation-topics`,
      { ...config, signal }
    );
    return response.data.result.topics ?? [];
  } catch (error) {
    throw wrapError(error);
  }
};

export interface CulturalGuide {
  faqId: number;
  category: string;
  question: string;
  answer: string;
}

export const getCulturalGuides = async (
  newsletterId: number,
  signal?: AbortSignal
): Promise<CulturalGuide[]> => {
  try {
    const config = await getAuthConfig();
    const response = await apiClient.get<{ result: { guides: CulturalGuide[] } }>(
      `/api/v1/newsletters/${newsletterId}/cultural-guides`,
      { ...config, signal }
    );
    return response.data.result.guides ?? [];
  } catch (error) {
    throw wrapError(error);
  }
};

export const fetchNewsletters = async (
  params: {
    childName?: string;
    search?: string;
    page?: number;
    sort?: 'recent' | 'oldest';
  },
  signal?: AbortSignal
): Promise<NewsletterListResult> => {
  try {
    const config = await getAuthConfig();
    const queryParams: Record<string, string | number> = {};
    if (params.childName) queryParams.childName = params.childName;
    if (params.search) queryParams.search = params.search;
    if (params.page !== undefined) queryParams.page = params.page;
    if (params.sort) queryParams.sort = params.sort;
    const response = await apiClient.get<{ result: NewsletterListResult }>('/api/v1/newsletters', {
      ...config,
      params: queryParams,
      signal,
    });
    return response.data.result;
  } catch (error) {
    throw wrapError(error);
  }
};
