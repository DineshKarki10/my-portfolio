export interface Project {
  title: string;
  description: string;
  tags: string[];
  github: string;
  demo?: string;
}

export const projects: Project[] = [
  {
    title: 'Customer Churn Prediction',
    description:
      'A machine learning model that predicts customer churn based on historical data, with a live Streamlit dashboard for drift monitoring.',
    tags: ['Python', 'Scikit-learn', 'Streamlit'],
    github: 'https://github.com/DineshKarki10/customer-churn-prediction',
    demo: 'https://customer-churn-prediction-gy3zhtgk3cb38cxqxgomej.streamlit.app/',
  },
  {
    title: 'Ecommerce ETL Pipeline',
    description:
      'Scheduled ETL pipeline that ingests raw CSV exports, validates schemas and loads cleaned star-schema tables into supabase.',
    tags: ['Python', 'Pandas', 'SQL', 'Airflow'],
    github: 'https://github.com/DineshKarki10/ecommerce-etl-pipeline',
  },
  {
    title: 'Documint AI Engine ',
    description:
      'RAG-powered document intelligence with PDF ingestion, ChromaDB, dual-LLM integration, and automated response evaluation.',
    tags: ['Python', 'PyTorch', 'Transformers', 'Hugging Face', 'ChromaDB'],
    github: 'https://github.com/DineshKarki10/documint-ai-engine',
  },
];

