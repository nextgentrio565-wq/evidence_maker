interface UserAgentData {
  getHighEntropyValues(hints: string[]): Promise<{ model?: string }>;
}

type NavigatorWithUserAgentData = Navigator & {
  userAgentData?: UserAgentData;
};

export async function captureDevice(): Promise<string> {
  const userAgentData = (navigator as NavigatorWithUserAgentData).userAgentData;
  if (!userAgentData) {
    return '';
  }

  try {
    const data = await userAgentData.getHighEntropyValues(['model']);
    return typeof data.model === 'string' ? data.model : '';
  } catch {
    return '';
  }
}
