import { NextRequest, NextResponse } from 'next/server';
import {
  evaluateDataScienceTestCases,
  executePythonDs,
} from '@/lib/ds-grading';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      code,
      stdin,
      testCases,
      questionTitle,
      questionDescription,
      category,
      tags,
    } = body;

    if (!code || typeof code !== 'string') {
      return NextResponse.json(
        { error: 'code is required and must be a string' },
        { status: 400 }
      );
    }

    if (Array.isArray(testCases) && testCases.length > 0) {
      const dsEval = await evaluateDataScienceTestCases(
        code,
        {
          title: typeof questionTitle === 'string' ? questionTitle : undefined,
          description: typeof questionDescription === 'string' ? questionDescription : undefined,
          category: typeof category === 'string' ? category : undefined,
          tags: Array.isArray(tags) ? tags : undefined,
        },
        testCases
      );

      return NextResponse.json({
        stdout: dsEval.stdout,
        stderr: dsEval.stderr,
        images: dsEval.images,
        testResults: dsEval.results,
        passedTests: dsEval.passedCount,
        totalTests: dsEval.totalCount,
        totalScore: dsEval.totalScore,
        maxScore: dsEval.maxScore,
        overallStatus: dsEval.overallStatus,
      });
    }

    const result = await executePythonDs(code, typeof stdin === 'string' ? stdin : '');
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        stdout: '',
        stderr: error instanceof Error ? error.message : 'Python Data Science runner unavailable',
        images: [],
      },
      { status: 500 }
    );
  }
}
