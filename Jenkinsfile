pipeline {
    agent any
    environment {
        REGISTRY = 'registry.docmesh.local/aksp'
        TAG      = "release-${env.BUILD_NUMBER}"
        NS       = 'docmesh-prod'
    }
    stages {
        stage('Checkout Git') {
            steps { checkout scm }
        }
        stage('TypeScript & GraphQL Tests (8 cases)') {
            steps { sh 'node --no-warnings --experimental-strip-types --test tests/docmesh.test.ts' }
        }
        stage('Docker Build & Push') {
            steps {
                sh "docker build -t ${REGISTRY}/docmesh:${TAG} ."
                sh "docker push ${REGISTRY}/docmesh:${TAG}"
            }
        }
        stage('Kubernetes Rolling Deploy') {
            steps {
                sh "kubectl apply -f k8s/docmesh-k8s.yaml"
                sh "kubectl rollout status -n ${NS} deployment/docmesh-gateway --timeout=120s"
            }
        }
    }
}
